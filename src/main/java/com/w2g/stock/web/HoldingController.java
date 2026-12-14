package com.w2g.stock.web;

import com.w2g.stock.domain.AdjustmentLog;
import com.w2g.stock.domain.DailyKline;
import com.w2g.stock.domain.Holding;
import com.w2g.stock.repository.AdjustmentLogRepository;
import com.w2g.stock.repository.DailyKlineRepository;
import com.w2g.stock.repository.HoldingRepository;
import com.w2g.stock.service.HoldingService;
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

    public HoldingController(HoldingService holdingService,
                             HoldingRepository holdingRepository,
                             DailyKlineRepository dailyKlineRepository,
                             AdjustmentLogRepository adjustmentLogRepository) {
        this.holdingService = holdingService;
        this.holdingRepository = holdingRepository;
        this.dailyKlineRepository = dailyKlineRepository;
        this.adjustmentLogRepository = adjustmentLogRepository;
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
            // 该笔买入后的加权成本（后续加仓时会重新加权）
            row.put("weightedCost", cumulativeShares > 0
                    ? holding.getCost().doubleValue() // 当前最终成本（作为参考）
                    : 0);
            result.add(row);
        }

        // 如果没有任何流水（旧持仓没有记录），补一个虚拟 open 记录
        if (result.isEmpty()) {
            Map<String, Object> row = new HashMap<>();
            row.put("id", 0);
            row.put("tradeType", "open");
            row.put("tradeAt", holding.getCreatedAt().toString());
            row.put("price", holding.getCost());
            row.put("shares", holding.getShares());
            row.put("amount", holding.getCost().multiply(BigDecimal.valueOf(holding.getShares())));
            row.put("cumulativeShares", holding.getShares());
            row.put("weightedCost", holding.getCost().doubleValue());
            result.add(row);
        }

        return result;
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
