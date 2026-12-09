package com.w2g.stock.repository;

import com.w2g.stock.domain.Stock;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface StockRepository extends JpaRepository<Stock, Long> {

    Optional<Stock> findBySymbol(String symbol);

    @Query("""
            select s from Stock s
            where s.code like concat(:q, '%')
               or s.name like concat('%', :q, '%')
               or s.symbol = :q
            order by s.code
            """)
    List<Stock> search(@Param("q") String q, Pageable pageable);
}
