package com.w2g.stock.service;

import com.w2g.stock.domain.Stock;
import com.w2g.stock.domain.WatchlistItem;
import com.w2g.stock.repository.StockRepository;
import com.w2g.stock.repository.WatchlistRepository;
import com.w2g.stock.util.Symbols;
import com.w2g.stock.web.dto.QuoteDto;
import com.w2g.stock.web.dto.WatchlistEntryDto;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class WatchlistService {

    private static final Logger log = LoggerFactory.getLogger(WatchlistService.class);

    private final WatchlistRepository watchlistRepository;
    private final StockRepository stockRepository;
    private final MarketDataService marketDataService;

    public WatchlistService(WatchlistRepository watchlistRepository,
                            StockRepository stockRepository,
                            MarketDataService marketDataService) {
        this.watchlistRepository = watchlistRepository;
        this.stockRepository = stockRepository;
        this.marketDataService = marketDataService;
    }

    public List<WatchlistEntryDto> list() {
        List<WatchlistItem> items = watchlistRepository.findAllByOrderByCreatedAtAsc();
        if (items.isEmpty()) {
            return List.of();
        }
        List<String> symbols = items.stream().map(WatchlistItem::getSymbol).toList();
        Map<String, QuoteDto> quotes;
        try {
            quotes = marketDataService.getQuotes(symbols).stream()
                    .collect(Collectors.toMap(QuoteDto::symbol, Function.identity()));
        } catch (Exception e) {
            log.warn("获取自选股行情失败: {}", e.getMessage());
            quotes = Map.of();
        }
        Map<String, QuoteDto> quoteMap = quotes;
        return items.stream()
                .map(item -> {
                    Stock stock = stockRepository.findBySymbol(item.getSymbol()).orElse(null);
                    String code = stock != null ? stock.getCode() : Symbols.codeOf(item.getSymbol());
                    String name = stock != null ? stock.getName() : item.getSymbol();
                    return new WatchlistEntryDto(item.getSymbol(), code, name, quoteMap.get(item.getSymbol()));
                })
                .toList();
    }

    @Transactional
    public void add(String rawSymbol) {
        String symbol = Symbols.normalize(rawSymbol);
        if (watchlistRepository.existsBySymbol(symbol)) {
            return;
        }
        if (stockRepository.findBySymbol(symbol).isEmpty()) {
            // 不在本地列表中的代码，用实时行情校验是否存在
            marketDataService.getQuote(symbol);
        }
        WatchlistItem item = new WatchlistItem();
        item.setSymbol(symbol);
        try {
            watchlistRepository.save(item);
        } catch (DataIntegrityViolationException ignored) {
            // 并发重复添加，忽略
        }
    }

    @Transactional
    public void remove(String rawSymbol) {
        watchlistRepository.deleteBySymbol(Symbols.normalize(rawSymbol));
    }
}
