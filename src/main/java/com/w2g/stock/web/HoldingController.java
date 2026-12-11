package com.w2g.stock.web;

import com.w2g.stock.domain.Holding;
import com.w2g.stock.service.HoldingService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/holdings")
public class HoldingController {

    private final HoldingService holdingService;

    public HoldingController(HoldingService holdingService) {
        this.holdingService = holdingService;
    }

    @GetMapping
    public List<Holding> list() {
        return holdingService.list();
    }

    @PostMapping
    public Holding create(@RequestBody Map<String, Object> body) {
        String symbol = (String) body.get("symbol");
        BigDecimal cost = decimal(body.get("cost"));
        Long shares = Long.valueOf(body.get("shares").toString());
        String stopMode = (String) body.get("stopMode");
        BigDecimal stopValue = body.get("stopValue") != null ? decimal(body.get("stopValue")) : null;
        return holdingService.create(symbol, cost, shares, stopMode, stopValue);
    }

    @PutMapping("/{id}")
    public Holding update(@PathVariable Long id, @RequestBody Map<String, Object> body) {
        BigDecimal cost = decimal(body.get("cost"));
        Long shares = Long.valueOf(body.get("shares").toString());
        String stopMode = (String) body.get("stopMode");
        BigDecimal stopValue = body.get("stopValue") != null ? decimal(body.get("stopValue")) : null;
        return holdingService.update(id, cost, shares, stopMode, stopValue);
    }

    @DeleteMapping("/{id}")
    public Map<String, Object> delete(@PathVariable Long id) {
        holdingService.delete(id);
        return Map.of("id", id, "deleted", true);
    }

    @PostMapping("/{id}/adjust")
    public Map<String, Object> adjust(@PathVariable Long id, @RequestBody Map<String, Object> body) {
        BigDecimal price = decimal(body.get("price"));
        long deltaShares = Long.valueOf(body.get("shares").toString());
        Holding result = holdingService.adjust(id, price, deltaShares);
        if (result == null) {
            return Map.of("id", id, "closed", true);
        }
        return Map.of("holding", result);
    }

    private BigDecimal decimal(Object value) {
        if (value instanceof BigDecimal bd) {
            return bd;
        }
        if (value instanceof Number num) {
            return new BigDecimal(num.toString());
        }
        return new BigDecimal(value.toString());
    }
}
