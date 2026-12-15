package com.w2g.stock.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * 持仓交易流水：记录每笔建仓 / 加仓 / 减仓
 */
@Entity
@Table(name = "adjustment_log")
public class AdjustmentLog {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** 关联持仓 ID */
    @Column(name = "holding_id", nullable = false)
    private Long holdingId;

    /** 交易类型：open（首次建仓）/ add（加仓）/ reduce（减仓） */
    @Column(name = "trade_type", nullable = false, length = 8)
    private String tradeType;

    /** 成交价 */
    @Column(nullable = false, precision = 12, scale = 3)
    private BigDecimal price;

    /** 本次股数（正数表示买入，负数表示卖出） */
    @Column(nullable = false)
    private Long shares;

    /** 本次成交金额 = price × shares（正数表示买入金额，负数表示卖出回笼） */
    @Column(name = "amount", nullable = false, precision = 14, scale = 2)
    private BigDecimal amount;

    /** 交易时间 */
    @Column(name = "trade_at", nullable = false)
    private LocalDateTime tradeAt;

    // ====== 两种独立止损配置 ======
    // 每笔记录可以同时配置两种止损方式，各自独立的比例和止损股数
    // capitalStopShares + pctStopShares 不能超过 |shares|（该笔总股数）

    /** 总资金风险比例（%），上限 2% */
    @Column(name = "capital_stop_pct", precision = 6, scale = 2)
    private BigDecimal capitalStopPct = new BigDecimal("1.00");

    /** 按资金止损的股数（0 表示不启用该方式） */
    @Column(name = "capital_stop_shares")
    private Long capitalStopShares = 0L;

    /** 该笔价格止损百分比（%） */
    @Column(name = "pct_stop_pct", precision = 6, scale = 2)
    private BigDecimal pctStopPct = new BigDecimal("5.00");

    /** 按价格百分比止损的股数（0 表示不启用该方式） */
    @Column(name = "pct_stop_shares")
    private Long pctStopShares = 0L;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Long getHoldingId() { return holdingId; }
    public void setHoldingId(Long holdingId) { this.holdingId = holdingId; }

    public String getTradeType() { return tradeType; }
    public void setTradeType(String tradeType) { this.tradeType = tradeType; }

    public BigDecimal getPrice() { return price; }
    public void setPrice(BigDecimal price) { this.price = price; }

    public Long getShares() { return shares; }
    public void setShares(Long shares) { this.shares = shares; }

    public BigDecimal getAmount() { return amount; }
    public void setAmount(BigDecimal amount) { this.amount = amount; }

    public LocalDateTime getTradeAt() { return tradeAt; }
    public void setTradeAt(LocalDateTime tradeAt) { this.tradeAt = tradeAt; }

    public BigDecimal getCapitalStopPct() { return capitalStopPct; }
    public void setCapitalStopPct(BigDecimal v) { this.capitalStopPct = v; }

    public Long getCapitalStopShares() { return capitalStopShares; }
    public void setCapitalStopShares(Long v) { this.capitalStopShares = v; }

    public BigDecimal getPctStopPct() { return pctStopPct; }
    public void setPctStopPct(BigDecimal v) { this.pctStopPct = v; }

    public Long getPctStopShares() { return pctStopShares; }
    public void setPctStopShares(Long v) { this.pctStopShares = v; }
}
