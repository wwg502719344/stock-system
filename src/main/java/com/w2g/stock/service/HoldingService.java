package com.w2g.stock.service;

import com.w2g.stock.domain.Holding;
import com.w2g.stock.repository.HoldingRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;

@Service
public class HoldingService {

    private final HoldingRepository holdingRepository;

    public HoldingService(HoldingRepository holdingRepository) {
        this.holdingRepository = holdingRepository;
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
        return holdingRepository.save(holding);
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
     *
     * @param id          持仓 ID
     * @param price       本次成交价
     * @param deltaShares 调整股数：正数加仓、负数减仓
     * @return 更新后的 Holding；若减至 0 则返回 null（持仓已删除）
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
        if (newShares == 0) {
            holdingRepository.delete(holding);
            return null;
        }

        BigDecimal oldCostAmount = holding.getCost().multiply(BigDecimal.valueOf(oldShares));
        BigDecimal adjustAmount = price.multiply(BigDecimal.valueOf(deltaShares));
        BigDecimal newCost = oldCostAmount.add(adjustAmount)
                .divide(BigDecimal.valueOf(newShares), 3, RoundingMode.HALF_UP);

        holding.setCost(newCost);
        holding.setShares(newShares);
        return holdingRepository.save(holding);
    }
}
