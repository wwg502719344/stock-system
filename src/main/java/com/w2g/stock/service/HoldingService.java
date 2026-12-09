package com.w2g.stock.service;

import com.w2g.stock.domain.Holding;
import com.w2g.stock.repository.HoldingRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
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
}
