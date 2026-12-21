package com.w2g.stock.web;

import com.w2g.stock.domain.AdjustmentLog;
import com.w2g.stock.domain.DailyKline;
import com.w2g.stock.domain.Holding;
import com.w2g.stock.domain.StopSnapshot;
import com.w2g.stock.repository.AdjustmentLogRepository;
import com.w2g.stock.repository.DailyKlineRepository;
import com.w2g.stock.repository.HoldingRepository;
import com.w2g.stock.repository.StopSnapshotRepository;
import com.w2g.stock.service.HoldingService;
import com.w2g.stock.service.MarketDataService;
import com.w2g.stock.web.dto.QuoteDto;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/holdings")
public class HoldingController {

    private final HoldingService holdingService;
    private final HoldingRepository holdingRepository;
    private final DailyKlineRepository dailyKlineRepository;
    private final AdjustmentLogRepository adjustmentLogRepository;
    private final StopSnapshotRepository stopSnapshotRepository;
    private final MarketDataService marketDataService;

    public HoldingController(HoldingService holdingService,
                             HoldingRepository holdingRepository,
                             DailyKlineRepository dailyKlineRepository,
                             AdjustmentLogRepository adjustmentLogRepository,
                             StopSnapshotRepository stopSnapshotRepository,
                             MarketDataService marketDataService) {
        this.holdingService = holdingService;
        this.holdingRepository = holdingRepository;
        this.dailyKlineRepository = dailyKlineRepository;
        this.adjustmentLogRepository = adjustmentLogRepository;
        this.stopSnapshotRepository = stopSnapshotRepository;
        this.marketDataService = marketDataService;
    }

    @GetMapping
    public List<Holding> list() {
        return holdingService.list();
    }

    @PostMapping
    public Holding create(@RequestBody Map<String, Object> body) {
        String symbol = (String) body.get("symbol");
        BigDecimal cost = decimal(body.get("cost"));
        Long shares = Long.valueOf(body.get("shares").toString());
        String stopMode = (String) body.get("stopMode");
        BigDecimal stopValue = body.get("stopValue") != null ? decimal(body.get("stopValue")) : null;
        return holdingService.create(symbol, cost, shares, stopMode, stopValue);
    }

    @PutMapping("/{id}")
    public Holding update(@PathVariable Long id, @RequestBody Map<String, Object> body) {
        BigDecimal cost = decimal(body.get("cost"));
        Long shares = Long.valueOf(body.get("shares").toString());
        String stopMode = (String) body.get("stopMode");
        BigDecimal stopValue = body.get("stopValue") != null ? decimal(body.get("stopValue")) : null;
        return holdingService.update(id, cost, shares, stopMode, stopValue);
    }

    @DeleteMapping("/{id}")
    public Map<String, Object> delete(@PathVariable Long id) {
        holdingService.delete(id);
        return Map.of("id", id, "deleted", true);
    }

    @PostMapping("/{id}/adjust")
    public Map<String, Object> adjust(@PathVariable Long id, @RequestBody Map<String, Object> body) {
        BigDecimal price = decimal(body.get("price"));
        long deltaShares = Long.valueOf(body.get("shares").toString());
        Holding result = holdingService.adjust(id, price, deltaShares);
        if (result == null) {
            return Map.of("id", id, "closed", true);
        }
        return Map.of("holding", result);
    }

    @GetMapping("/{id}/profit-curve")
    public Map<String, Object> profitCurve(@PathVariable Long id) {
        Holding holding = holdingRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Holding not found: " + id));

        // 先刷新该股票和上证指数的K线数据（带5分钟缓存）
        try {
            marketDataService.getKline(holding.getSymbol(), 320);
            marketDataService.getKline("sh000001", 320);
        } catch (Exception ignored) {
            // 刷新失败时继续使用已有缓存数据，不阻断收益曲线展示
        }

        BigDecimal cost = holding.getCost();
        long shares = holding.getShares();
        LocalDate createdDate = holding.getCreatedAt().toLocalDate();

        // 获取该股票的 K 线，只取建仓日期之后的数据
        List<DailyKline> allKlines = dailyKlineRepository.findBySymbolOrderByTradeDateAsc(holding.getSymbol());
        List<DailyKline> klines = new ArrayList<>();
        for (DailyKline k : allKlines) {
            if (!k.getTradeDate().isBefore(createdDate)) {
                klines.add(k);
            }
        }

        // 获取上证指数基准（sh000001），同样过滤并 map
        List<DailyKline> indexKlines = dailyKlineRepository.findBySymbolOrderByTradeDateAsc("sh000001");
        Map<LocalDate, Double> indexCloseMap = new HashMap<>();
        for (DailyKline k : indexKlines) {
            if (!k.getTradeDate().isBefore(createdDate)) {
                indexCloseMap.put(k.getTradeDate(), k.getClose());
            }
        }

        // 基准起点：建仓日期前最近一个交易日的上证指数收盘价
        double indexBase = 0;
        for (DailyKline k : indexKlines) {
            if (!k.getTradeDate().isAfter(createdDate)) {
                indexBase = k.getClose();
            } else {
                break;
            }
        }

        List<String> dates = new ArrayList<>();
        List<Double> pnlPcts = new ArrayList<>();   // 个股收益率
        List<Double> pnlAmounts = new ArrayList<>(); // 盈亏金额
        List<Double> totalAssets = new ArrayList<>(); // 总资产
        List<Double> indexPcts = new ArrayList<>();  // 上证指数收益率

        double costDouble = cost.doubleValue();
        double costAmount = costDouble * shares;

        // 虚拟起点：建仓日的前一天 = 0%（成本价基准），保证至少有一条可连线的起点
        LocalDate anchorDate = createdDate.minusDays(1);
        dates.add(anchorDate.toString());
        pnlPcts.add(0.0);
        pnlAmounts.add(0.0);
        totalAssets.add(Math.round(costAmount * 100.0) / 100.0);
        // 指数起点也是 0（如果能找到建仓日或之前的指数收盘价）
        if (indexBase > 0) {
            indexPcts.add(0.0);
        } else {
            indexPcts.add(null);
        }

        // 真实 K 线：全部正常计算涨跌幅（包括建仓日当天的真实涨跌）
        for (DailyKline k : klines) {
            double close = k.getClose();
            double pct = (close - costDouble) / costDouble * 100;
            double amount = (close - costDouble) * shares;
            double asset = close * shares;

            dates.add(k.getTradeDate().toString());
            pnlPcts.add(Math.round(pct * 10000.0) / 10000.0);
            pnlAmounts.add(Math.round(amount * 100.0) / 100.0);
            totalAssets.add(Math.round(asset * 100.0) / 100.0);

            // 基准指数收益率
            Double idxClose = indexCloseMap.get(k.getTradeDate());
            if (idxClose != null && indexBase > 0) {
                double idxPct = (idxClose - indexBase) / indexBase * 100;
                indexPcts.add(Math.round(idxPct * 10000.0) / 10000.0);
            } else {
                indexPcts.add(null);
            }
        }

        // 用实时行情补今日收益点（日K线要等收盘后才有，盘中用实时价）
        LocalDate today = LocalDate.now();
        LocalDate lastKlineDate = klines.isEmpty() ? createdDate : klines.get(klines.size() - 1).getTradeDate();
        if (!lastKlineDate.isAfter(today.minusDays(1))) {
            // 个股实时价
            try {
                QuoteDto quote = marketDataService.getQuote(holding.getSymbol());
                if (quote != null && quote.price() > 0) {
                    double pct = (quote.price() - costDouble) / costDouble * 100;
                    double amount = (quote.price() - costDouble) * shares;
                    double asset = quote.price() * shares;
                    dates.add(today.toString());
                    pnlPcts.add(Math.round(pct * 10000.0) / 10000.0);
                    pnlAmounts.add(Math.round(amount * 100.0) / 100.0);
                    totalAssets.add(Math.round(asset * 100.0) / 100.0);
                }
            } catch (Exception ignored) {
                // 实时行情拿不到就跳过补点
            }

            // 指数实时价
            try {
                QuoteDto idxQuote = marketDataService.getQuote("sh000001");
                if (idxQuote != null && idxQuote.price() > 0 && indexBase > 0) {
                    double idxPct = (idxQuote.price() - indexBase) / indexBase * 100;
                    indexPcts.add(Math.round(idxPct * 10000.0) / 10000.0);
                } else if (!indexPcts.isEmpty()) {
                    indexPcts.add(indexPcts.get(indexPcts.size() - 1));
                }
            } catch (Exception ignored) {
                if (!indexPcts.isEmpty()) {
                    indexPcts.add(indexPcts.get(indexPcts.size() - 1));
                }
            }
        }

        Map<String, Object> result = new HashMap<>();
        result.put("symbol", holding.getSymbol());
        result.put("cost", costDouble);
        result.put("shares", shares);
        result.put("costAmount", Math.round(costAmount * 100.0) / 100.0);
        result.put("createdAt", holding.getCreatedAt().toString());
        result.put("dates", dates);
        result.put("pnlPcts", pnlPcts);
        result.put("pnlAmounts", pnlAmounts);
        result.put("totalAssets", totalAssets);
        result.put("indexPcts", indexPcts);
        return result;
    }

    /**
     * 持仓交易流水（建仓 / 加仓 / 减仓历史）
     */
    @GetMapping("/{id}/adjustments")
    public List<Map<String, Object>> adjustments(@PathVariable Long id) {
        Holding holding = holdingRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Holding not found: " + id));

        List<AdjustmentLog> logs = adjustmentLogRepository.findByHoldingIdOrderByTradeAtAsc(id);

        // 累计持仓股数，用于计算每笔后的持仓位置
        long cumulativeShares = 0;
        List<Map<String, Object>> result = new ArrayList<>();
        for (AdjustmentLog log : logs) {
            cumulativeShares += log.getShares();
            Map<String, Object> row = new HashMap<>();
            row.put("id", log.getId());
            row.put("tradeType", log.getTradeType()); // open / add / reduce
            row.put("tradeAt", log.getTradeAt().toString());
            row.put("price", log.getPrice());
            row.put("shares", log.getShares());
            row.put("amount", log.getAmount());
            row.put("cumulativeShares", cumulativeShares);
            row.put("weightedCost", cumulativeShares > 0
                    ? holding.getCost().doubleValue() // 当前最终成本（作为参考）
                    : 0);
            row.put("capitalStopPct", log.getCapitalStopPct());
            row.put("capitalStopShares", log.getCapitalStopShares());
            row.put("pctStopPct", log.getPctStopPct());
            row.put("pctStopShares", log.getPctStopShares());
            result.add(row);
        }

        // 如果没有任何流水（旧持仓没有记录），自动落一条 open 记录到数据库
        if (result.isEmpty()) {
            AdjustmentLog auto = new AdjustmentLog();
            auto.setHoldingId(holding.getId());
            auto.setTradeType("open");
            auto.setPrice(holding.getCost());
            auto.setShares(holding.getShares());
            auto.setAmount(holding.getCost().multiply(BigDecimal.valueOf(holding.getShares())));
            auto.setTradeAt(holding.getCreatedAt());
            auto.setCapitalStopPct(new BigDecimal("1.00"));
            auto.setCapitalStopShares(holding.getShares());
            auto.setPctStopPct(new BigDecimal("5.00"));
            auto.setPctStopShares(0L);
            auto = adjustmentLogRepository.save(auto);

            Map<String, Object> row = new HashMap<>();
            row.put("id", auto.getId()); // 真实 id，前端保存能持久化
            row.put("tradeType", "open");
            row.put("tradeAt", holding.getCreatedAt().toString());
            row.put("price", holding.getCost());
            row.put("shares", holding.getShares());
            row.put("amount", holding.getCost().multiply(BigDecimal.valueOf(holding.getShares())));
            row.put("cumulativeShares", holding.getShares());
            row.put("weightedCost", holding.getCost().doubleValue());
            row.put("capitalStopPct", auto.getCapitalStopPct());
            row.put("capitalStopShares", auto.getCapitalStopShares());
            row.put("pctStopPct", auto.getPctStopPct());
            row.put("pctStopShares", auto.getPctStopShares());
            result.add(row);
        }

        return result;
    }

    /**
     * 更新某笔交易的止损配置（两种方式独立配置）
     * body: { capitalStopPct, capitalStopShares, pctStopPct, pctStopShares }
     * 校验: capitalStopShares + pctStopShares 不能超过 |shares|
     */
    @PutMapping("/adjustments/{adjId}/stop")
    public Map<String, Object> updateAdjustmentStop(@PathVariable Long adjId,
                                                     @RequestBody Map<String, Object> body) {
        AdjustmentLog log = adjustmentLogRepository.findById(adjId)
                .orElseThrow(() -> new IllegalArgumentException("AdjustmentLog not found: " + adjId));

        long capitalShares = body.containsKey("capitalStopShares")
                ? Long.parseLong(body.get("capitalStopShares").toString())
                : log.getCapitalStopShares();
        long pctShares = body.containsKey("pctStopShares")
                ? Long.parseLong(body.get("pctStopShares").toString())
                : log.getPctStopShares();
        long totalStop = Math.abs(capitalShares) + Math.abs(pctShares);
        long maxShares = Math.abs(log.getShares());
        if (totalStop > maxShares) {
            throw new IllegalArgumentException(
                    "止损股数合计 (" + totalStop + ") 不能超过该笔总股数 (" + maxShares + ")");
        }

        if (body.containsKey("capitalStopPct")) {
            BigDecimal pct = new BigDecimal(body.get("capitalStopPct").toString());
            if (pct.compareTo(BigDecimal.ZERO) < 0 || pct.compareTo(new BigDecimal("2.00")) > 0) {
                throw new IllegalArgumentException("总资金风险比例必须在 0 ~ 2% 之间");
            }
            log.setCapitalStopPct(pct);
        }
        if (body.containsKey("capitalStopShares")) {
            log.setCapitalStopShares(capitalShares);
        }
        if (body.containsKey("pctStopPct")) {
            log.setPctStopPct(new BigDecimal(body.get("pctStopPct").toString()));
        }
        if (body.containsKey("pctStopShares")) {
            log.setPctStopShares(pctShares);
        }

        log = adjustmentLogRepository.save(log);
        Map<String, Object> result = new HashMap<>();
        result.put("id", log.getId());
        result.put("capitalStopPct", log.getCapitalStopPct());
        result.put("capitalStopShares", log.getCapitalStopShares());
        result.put("pctStopPct", log.getPctStopPct());
        result.put("pctStopShares", log.getPctStopShares());
        return result;
    }

    /**
     * 取某持仓最近的止损快照（最多 10 条，按日期倒序）
     */
    @GetMapping("/{id}/stop-snapshots")
    public List<Map<String, Object>> stopSnapshots(@PathVariable Long id) {
        List<StopSnapshot> snaps = stopSnapshotRepository.findRecentByHoldingId(id, 10);
        List<Map<String, Object>> out = new ArrayList<>();
        for (StopSnapshot s : snaps) {
            Map<String, Object> row = new HashMap<>();
            row.put("id", s.getId());
            row.put("snapshotDate", s.getSnapshotDate().toString());
            row.put("closePrice", s.getClosePrice());
            row.put("capital", s.getCapital());
            row.put("riskPct", s.getRiskPct());
            row.put("riskShares", s.getRiskShares());
            row.put("retracePct", s.getRetracePct());
            row.put("peakRetrace", s.getPeakRetrace());
            row.put("riskBudget", s.getRiskBudget());
            row.put("pct5", s.getPct5());
            row.put("pct8", s.getPct8());
            row.put("ma5", s.getMa5());
            row.put("ma10", s.getMa10());
            row.put("ma20", s.getMa20());
            row.put("low20", s.getLow20());
            out.add(row);
        }
        return out;
    }

    /**
     * 保存一条止损快照（upsert：同 holdingId + snapshotDate 覆盖旧的）
     * body 字段与 StopSnapshot 同：
     *   snapshotDate, closePrice, capital, riskPct, riskShares, retracePct,
     *   peakRetrace, riskBudget, pct5, pct8, ma5, ma10, ma20, low20
     */
    @PostMapping("/{id}/stop-snapshots")
    public Map<String, Object> saveStopSnapshot(@PathVariable Long id,
                                                @RequestBody Map<String, Object> body) {
        Holding holding = holdingRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Holding not found: " + id));

        LocalDate date = LocalDate.parse(body.get("snapshotDate").toString());
        StopSnapshot snap = stopSnapshotRepository
                .findByHoldingIdAndSnapshotDate(id, date)
                .orElseGet(() -> {
                    StopSnapshot s = new StopSnapshot();
                    s.setHoldingId(id);
                    s.setSnapshotDate(date);
                    return s;
                });

        snap.setClosePrice(body.get("closePrice") != null ? decimal(body.get("closePrice")) : null);
        snap.setCapital(body.get("capital") != null ? decimal(body.get("capital")) : null);
        snap.setRiskPct(body.get("riskPct") != null ? decimal(body.get("riskPct")) : null);
        snap.setRiskShares(body.get("riskShares") != null ? Long.parseLong(body.get("riskShares").toString()) : null);
        snap.setRetracePct(body.get("retracePct") != null ? decimal(body.get("retracePct")) : null);
        snap.setPeakRetrace(body.get("peakRetrace") != null ? decimal(body.get("peakRetrace")) : null);
        snap.setRiskBudget(body.get("riskBudget") != null ? decimal(body.get("riskBudget")) : null);
        snap.setPct5(body.get("pct5") != null ? decimal(body.get("pct5")) : null);
        snap.setPct8(body.get("pct8") != null ? decimal(body.get("pct8")) : null);
        snap.setMa5(body.get("ma5") != null ? decimal(body.get("ma5")) : null);
        snap.setMa10(body.get("ma10") != null ? decimal(body.get("ma10")) : null);
        snap.setMa20(body.get("ma20") != null ? decimal(body.get("ma20")) : null);
        snap.setLow20(body.get("low20") != null ? decimal(body.get("low20")) : null);

        snap = stopSnapshotRepository.save(snap);
        return Map.of("id", snap.getId(), "snapshotDate", snap.getSnapshotDate().toString(), "saved", true);
    }

    private BigDecimal decimal(Object value) {
        if (value instanceof BigDecimal bd) {
            return bd;
        }
        if (value instanceof Number num) {
            return new BigDecimal(num.toString());
        }
        return new BigDecimal(value.toString());
    }
}
