package com.w2g.stock.repository;

import com.w2g.stock.domain.DailyKline;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface DailyKlineRepository extends JpaRepository<DailyKline, Long> {

    List<DailyKline> findBySymbolOrderByTradeDateAsc(String symbol);
}
