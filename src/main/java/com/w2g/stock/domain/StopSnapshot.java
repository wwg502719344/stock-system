package com.w2g.stock.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * 每日止损快照：记录某持仓在某一天、某一组合参数下各止损方式的计算结果。
 * 同一 holdingId + snapshotDate + riskPct + retracePct 唯一，每天写一条。
 */
@Entity
@Table(name = "stop_snapshot", indexes = {
        @Index(name = "idx_ss_holding_date", columnList = "holding_id, snapshot_date")
})
public class StopSnapshot {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "holding_id", nullable = false)
    private Long holdingId;

    @Column(name = "snapshot_date", nullable = false)
    private LocalDate snapshotDate;

    /** 当天收盘价（或实时行情价） */
    @Column(name = "close_price", precision = 12, scale = 3)
    private BigDecimal closePrice;

    /** 参数：总资金 */
    @Column(name = "capital", precision = 14, scale = 2)
    private BigDecimal capital;

    /** 参数：单笔风险 (%) */
    @Column(name = "risk_pct", precision = 6, scale = 2)
    private BigDecimal riskPct;

    /** 参数：持仓股数（用于总仓风险反推） */
    @Column(name = "risk_shares")
    private Long riskShares;

    /** 参数：峰值回撤 (%) */
    @Column(name = "retrace_pct", precision = 6, scale = 2)
    private BigDecimal retracePct;

    // ===== 各方式止损价快照 =====

    @Column(name = "peak_retrace", precision = 12, scale = 3)
    private BigDecimal peakRetrace;

    @Column(name = "risk_budget", precision = 12, scale = 3)
    private BigDecimal riskBudget;

    @Column(name = "pct5", precision = 12, scale = 3)
    private BigDecimal pct5;

    @Column(name = "pct8", precision = 12, scale = 3)
    private BigDecimal pct8;

    @Column(name = "ma5", precision = 12, scale = 3)
    private BigDecimal ma5;

    @Column(name = "ma10", precision = 12, scale = 3)
    private BigDecimal ma10;

    @Column(name = "ma20", precision = 12, scale = 3)
    private BigDecimal ma20;

    @Column(name = "low20", precision = 12, scale = 3)
    private BigDecimal low20;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Long getHoldingId() { return holdingId; }
    public void setHoldingId(Long holdingId) { this.holdingId = holdingId; }

    public LocalDate getSnapshotDate() { return snapshotDate; }
    public void setSnapshotDate(LocalDate snapshotDate) { this.snapshotDate = snapshotDate; }

    public BigDecimal getClosePrice() { return closePrice; }
    public void setClosePrice(BigDecimal closePrice) { this.closePrice = closePrice; }

    public BigDecimal getCapital() { return capital; }
    public void setCapital(BigDecimal capital) { this.capital = capital; }

    public BigDecimal getRiskPct() { return riskPct; }
    public void setRiskPct(BigDecimal riskPct) { this.riskPct = riskPct; }

    public Long getRiskShares() { return riskShares; }
    public void setRiskShares(Long riskShares) { this.riskShares = riskShares; }

    public BigDecimal getRetracePct() { return retracePct; }
    public void setRetracePct(BigDecimal retracePct) { this.retracePct = retracePct; }

    public BigDecimal getPeakRetrace() { return peakRetrace; }
    public void setPeakRetrace(BigDecimal peakRetrace) { this.peakRetrace = peakRetrace; }

    public BigDecimal getRiskBudget() { return riskBudget; }
    public void setRiskBudget(BigDecimal riskBudget) { this.riskBudget = riskBudget; }

    public BigDecimal getPct5() { return pct5; }
    public void setPct5(BigDecimal pct5) { this.pct5 = pct5; }

    public BigDecimal getPct8() { return pct8; }
    public void setPct8(BigDecimal pct8) { this.pct8 = pct8; }

    public BigDecimal getMa5() { return ma5; }
    public void setMa5(BigDecimal ma5) { this.ma5 = ma5; }

    public BigDecimal getMa10() { return ma10; }
    public void setMa10(BigDecimal ma10) { this.ma10 = ma10; }

    public BigDecimal getMa20() { return ma20; }
    public void setMa20(BigDecimal ma20) { this.ma20 = ma20; }

    public BigDecimal getLow20() { return low20; }
    public void setLow20(BigDecimal low20) { this.low20 = low20; }
}
