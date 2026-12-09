package com.w2g.stock.repository;

import com.w2g.stock.domain.MinuteBar;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface MinuteBarRepository extends JpaRepository<MinuteBar, Long> {

    List<MinuteBar> findBySymbolAndTradeDateOrderByBarTimeAsc(String symbol, LocalDate tradeDate);

    Optional<MinuteBar> findTop1BySymbolOrderByTradeDateDesc(String symbol);
}
