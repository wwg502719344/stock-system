package com.w2g.stock.service;

import com.w2g.stock.web.dto.MarketOverviewDto;
import com.w2g.stock.web.dto.QuoteDto;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
public class MarketOverviewService {

    private static final List<String> INDEX_SYMBOLS =
            List.of("sh000001", "sz399001", "sz399006", "sh000300");

    private final MarketDataService marketDataService;
    private final MarketDataClient marketDataClient;

    @Value("${app.market.overview-cache-seconds:20}")
    private long cacheSeconds;

    private volatile MarketOverviewDto cached;
    private volatile long cachedAt;

    public MarketOverviewService(MarketDataService marketDataService, MarketDataClient marketDataClient) {
        this.marketDataService = marketDataService;
        this.marketDataClient = marketDataClient;
    }

    public MarketOverviewDto overview() {
        long now = System.currentTimeMillis();
        if (cached != null && now - cachedAt < cacheSeconds * 1000L) {
            return cached;
        }
        List<QuoteDto> indices = safeQuotes(INDEX_SYMBOLS);
        List<QuoteDto> gainers = safeQuotes(marketDataClient.fetchRankingSymbols("changepercent", false, 8));
        List<QuoteDto> losers = safeQuotes(marketDataClient.fetchRankingSymbols("changepercent", true, 8));
        MarketOverviewDto result = new MarketOverviewDto(indices, gainers, losers);
        cached = result;
        cachedAt = now;
        return result;
    }

    private List<QuoteDto> safeQuotes(List<String> symbols) {
        if (symbols.isEmpty()) {
            return List.of();
        }
        try {
            return marketDataService.getQuotes(symbols);
        } catch (Exception e) {
            return List.of();
        }
    }
}
