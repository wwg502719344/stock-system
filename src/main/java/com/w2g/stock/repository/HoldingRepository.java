package com.w2g.stock.repository;

import com.w2g.stock.domain.Holding;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface HoldingRepository extends JpaRepository<Holding, Long> {

    List<Holding> findAllByOrderBySymbolAsc();
}
