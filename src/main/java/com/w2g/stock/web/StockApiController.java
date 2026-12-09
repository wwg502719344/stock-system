package com.w2g.stock.web;

import com.w2g.stock.service.MarketDataService;
import com.w2g.stock.service.MarketOverviewService;
import com.w2g.stock.service.StockCatalogService;
import com.w2g.stock.service.WatchlistService;
import com.w2g.stock.web.dto.KlinePointDto;
import com.w2g.stock.web.dto.MarketOverviewDto;
import com.w2g.stock.web.dto.MinuteDto;
import com.w2g.stock.web.dto.QuoteDto;
import com.w2g.stock.web.dto.SearchItemDto;
import com.w2g.stock.web.dto.WatchlistEntryDto;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class StockApiController {

    private final StockCatalogService catalogService;
    private final MarketDataService marketDataService;
    private final WatchlistService watchlistService;
    private final MarketOverviewService overviewService;

    public StockApiController(StockCatalogService catalogService,
                              MarketDataService marketDataService,
                              WatchlistService watchlistService,
                              MarketOverviewService overviewService) {
        this.catalogService = catalogService;
        this.marketDataService = marketDataService;
        this.watchlistService = watchlistService;
        this.overviewService = overviewService;
    }

    @GetMapping("/stocks/search")
    public List<SearchItemDto> search(@RequestParam(name = "q", required = false) String keyword) {
        return catalogService.search(keyword);
    }

    @GetMapping("/stocks/{symbol}/quote")
    public QuoteDto quote(@PathVariable String symbol) {
        return marketDataService.getQuote(symbol);
    }

    @GetMapping("/stocks/{symbol}/minute")
    public MinuteDto minute(@PathVariable String symbol) {
        return marketDataService.getMinute(symbol);
    }

    @GetMapping("/stocks/{symbol}/kline")
    public List<KlinePointDto> kline(@PathVariable String symbol,
                                     @RequestParam(name = "limit", defaultValue = "250") int limit) {
        return marketDataService.getKline(symbol, limit);
    }

    @PostMapping("/stocks/sync")
    public Map<String, Object> syncStocks() {
        int total = catalogService.syncFromSina();
        return Map.of("updated", total);
    }

    @GetMapping("/watchlist")
    public List<WatchlistEntryDto> watchlist() {
        return watchlistService.list();
    }

    @PostMapping("/watchlist/{symbol}")
    public Map<String, Object> addWatchlist(@PathVariable String symbol) {
        watchlistService.add(symbol);
        return Map.of("symbol", symbol, "watched", true);
    }

    @DeleteMapping("/watchlist/{symbol}")
    public Map<String, Object> removeWatchlist(@PathVariable String symbol) {
        watchlistService.remove(symbol);
        return Map.of("symbol", symbol, "watched", false);
    }

    @GetMapping("/market/overview")
    public MarketOverviewDto overview() {
        return overviewService.overview();
    }
}
