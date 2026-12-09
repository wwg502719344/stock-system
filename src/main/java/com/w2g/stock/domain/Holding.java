package com.w2g.stock.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "holding")
public class Holding {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 16)
    private String symbol;

    @Column(nullable = false, precision = 12, scale = 3)
    private BigDecimal cost;

    @Column(nullable = false)
    private Long shares;

    /** 止损模式：pct / ma5 / ma10 / ma20 / low20 */
    @Column(name = "stop_mode", nullable = false, length = 16)
    private String stopMode;

    /** 当 stopMode = pct 时，这里存百分比数值（如 5.0 表示 5%）；技术位时为 null */
    @Column(name = "stop_value", precision = 8, scale = 2)
    private BigDecimal stopValue;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    @PrePersist
    void prePersist() {
        LocalDateTime now = LocalDateTime.now();
        createdAt = now;
        updatedAt = now;
    }

    @PreUpdate
    void preUpdate() {
        updatedAt = LocalDateTime.now();
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getSymbol() { return symbol; }
    public void setSymbol(String symbol) { this.symbol = symbol; }

    public BigDecimal getCost() { return cost; }
    public void setCost(BigDecimal cost) { this.cost = cost; }

    public Long getShares() { return shares; }
    public void setShares(Long shares) { this.shares = shares; }

    public String getStopMode() { return stopMode; }
    public void setStopMode(String stopMode) { this.stopMode = stopMode; }

    public BigDecimal getStopValue() { return stopValue; }
    public void setStopValue(BigDecimal stopValue) { this.stopValue = stopValue; }

    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }

    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
