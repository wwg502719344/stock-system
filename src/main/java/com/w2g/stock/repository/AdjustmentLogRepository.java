package com.w2g.stock.repository;

import com.w2g.stock.domain.AdjustmentLog;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface AdjustmentLogRepository extends JpaRepository<AdjustmentLog, Long> {
    List<AdjustmentLog> findByHoldingIdOrderByTradeAtAsc(Long holdingId);
}
