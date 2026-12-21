package com.w2g.stock.repository;

import com.w2g.stock.domain.StopSnapshot;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface StopSnapshotRepository extends JpaRepository<StopSnapshot, Long> {
    List<StopSnapshot> findByHoldingIdOrderBySnapshotDateDesc(Long holdingId);

    Optional<StopSnapshot> findByHoldingIdAndSnapshotDate(Long holdingId, LocalDate snapshotDate);

    /** 取某持仓最近 N 条快照 */
    @Query(value = "SELECT * FROM stop_snapshot WHERE holding_id = ?1 ORDER BY snapshot_date DESC LIMIT ?2", nativeQuery = true)
    List<StopSnapshot> findRecentByHoldingId(Long holdingId, int limit);
}
