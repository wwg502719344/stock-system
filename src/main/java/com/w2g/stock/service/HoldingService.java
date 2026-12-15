package com.w2g.stock.service;

import com.w2g.stock.domain.AdjustmentLog;
import com.w2g.stock.domain.Holding;
import com.w2g.stock.repository.AdjustmentLogRepository;
import com.w2g.stock.repository.HoldingRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.List;

@Service
public class HoldingService {

    private final HoldingRepository holdingRepository;
    private final AdjustmentLogRepository adjustmentLogRepository;

    public HoldingService(HoldingRepository holdingRepository,
                          AdjustmentLogRepository adjustmentLogRepository) {
        this.holdingRepository = holdingRepository;
        this.adjustmentLogRepository = adjustmentLogRepository;
    }

    public List<Holding> list() {
        return holdingRepository.findAllByOrderBySymbolAsc();
    }

    @Transactional
    public Holding create(String symbol, BigDecimal cost, Long shares, String stopMode, BigDecimal stopValue) {
        Holding holding = new Holding();
        holding.setSymbol(symbol);
        holding.setCost(cost);
        holding.setShares(shares);
        holding.setStopMode(stopMode);
        holding.setStopValue(stopValue);
        holding = holdingRepository.save(holding);

        // 记录首次建仓流水
        saveLog(holding.getId(), "open", cost, shares);
        return holding;
    }

    @Transactional
    public Holding update(Long id, BigDecimal cost, Long shares, String stopMode, BigDecimal stopValue) {
        Holding holding = holdingRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Holding not found: " + id));
        holding.setCost(cost);
        holding.setShares(shares);
        holding.setStopMode(stopMode);
        holding.setStopValue(stopValue);
        return holdingRepository.save(holding);
    }

    @Transactional
    public void delete(Long id) {
        // 级联删除流水
        adjustmentLogRepository.deleteAll(adjustmentLogRepository.findByHoldingIdOrderByTradeAtAsc(id));
        holdingRepository.deleteById(id);
    }

    /**
     * 加仓 / 减仓调整（统一资金流口径）
     * <pre>
     * 新单位成本 = (原总成本 + 本次成交金额) / 新股数
     * 其中：本次成交金额 = price × deltaShares
     *   - 加仓（delta > 0）：成交金额为正，总成本增加
     *   - 减仓（delta < 0）：成交金额为负，总成本减少
     *     · 盈利卖出（price > cost）：成本被摊薄，剩余持仓成本降低
     *     · 亏损卖出（price < cost）：亏损摊到剩余持仓，成本升高
     * </pre>
     */
    @Transactional
    public Holding adjust(Long id, BigDecimal price, long deltaShares) {
        if (deltaShares == 0) {
            throw new IllegalArgumentException("调整股数不能为 0");
        }
        Holding holding = holdingRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Holding not found: " + id));

        long oldShares = holding.getShares();
        long newShares = oldShares + deltaShares;
        if (newShares < 0) {
            throw new IllegalArgumentException("减仓股数超过当前持仓（当前 " + oldShares + " 股）");
        }

        String tradeType = deltaShares > 0 ? "add" : "reduce";
        long signedShares = deltaShares; // 正数加仓、负数减仓

        if (newShares == 0) {
            // 清仓：记录最后一笔后删除持仓
            saveLog(id, tradeType, price, signedShares);
            adjustmentLogRepository.deleteAll(adjustmentLogRepository.findByHoldingIdOrderByTradeAtAsc(id));
            holdingRepository.delete(holding);
            return null;
        }

        BigDecimal oldCostAmount = holding.getCost().multiply(BigDecimal.valueOf(oldShares));
        BigDecimal adjustAmount = price.multiply(BigDecimal.valueOf(deltaShares));
        BigDecimal newCost = oldCostAmount.add(adjustAmount)
                .divide(BigDecimal.valueOf(newShares), 3, RoundingMode.HALF_UP);

        holding.setCost(newCost);
        holding.setShares(newShares);
        holding = holdingRepository.save(holding);

        // 记录本次调整流水
        saveLog(id, tradeType, price, signedShares);
        return holding;
    }

    private void saveLog(Long holdingId, String tradeType, BigDecimal price, long signedShares) {
        AdjustmentLog log = new AdjustmentLog();
        log.setHoldingId(holdingId);
        log.setTradeType(tradeType);
        log.setPrice(price);
        log.setShares(signedShares);
        log.setAmount(price.multiply(BigDecimal.valueOf(signedShares)));
        log.setTradeAt(LocalDateTime.now());
        // 默认：买入时全用资金止损（1%），卖出（减仓）不设止损
        if (signedShares > 0) {
            log.setCapitalStopPct(new BigDecimal("1.00"));
            log.setCapitalStopShares(signedShares);
            log.setPctStopPct(new BigDecimal("5.00"));
            log.setPctStopShares(0L);
        }
        adjustmentLogRepository.save(log);
    }
}
