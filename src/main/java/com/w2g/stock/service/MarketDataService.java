package com.w2g.stock.service;

import com.w2g.stock.domain.DailyKline;
import com.w2g.stock.domain.MinuteBar;
import com.w2g.stock.repository.DailyKlineRepository;
import com.w2g.stock.repository.MinuteBarRepository;
import com.w2g.stock.util.Symbols;
import com.w2g.stock.web.dto.KlinePointDto;
import com.w2g.stock.web.dto.MinuteDto;
import com.w2g.stock.web.dto.MinutePointDto;
import com.w2g.stock.web.dto.QuoteDto;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

@Service
public class MarketDataService {

    private static final Logger log = LoggerFactory.getLogger(MarketDataService.class);

    private final MarketDataClient client;
    private final MarketCacheWriter cacheWriter;
    private final DailyKlineRepository klineRepository;
    private final MinuteBarRepository minuteBarRepository;

    private final Map<String, Long> klineSyncedAt = new ConcurrentHashMap<>();
    private final Map<String, Long> minuteSyncedAt = new ConcurrentHashMap<>();

    @Value("${app.market.kline-count:320}")
    private int klineCount;

    @Value("${app.market.minute-cache-seconds:30}")
    private long minuteCacheSeconds;

    @Value("${app.market.kline-cache-seconds:300}")
    private long klineCacheSeconds;

    public MarketDataService(MarketDataClient client,
                             MarketCacheWriter cacheWriter,
                             DailyKlineRepository klineRepository,
                             MinuteBarRepository minuteBarRepository) {
        this.client = client;
        this.cacheWriter = cacheWriter;
        this.klineRepository = klineRepository;
        this.minuteBarRepository = minuteBarRepository;
    }

    public QuoteDto getQuote(String rawSymbol) {
        String symbol = Symbols.normalize(rawSymbol);
        QuoteDto quote = client.fetchQuotes(List.of(symbol)).get(symbol);
        if (quote == null) {
            throw new UpstreamException("未获取到 " + symbol + " 的行情，请稍后重试");
        }
        return quote;
    }

    public List<QuoteDto> getQuotes(Collection<String> rawSymbols) {
        List<String> symbols = rawSymbols.stream()
                .map(Symbols::normalize)
                .distinct()
                .toList();
        if (symbols.isEmpty()) {
            return List.of();
        }
        Map<String, QuoteDto> quotes = client.fetchQuotes(symbols);
        return symbols.stream()
                .map(quotes::get)
                .filter(Objects::nonNull)
                .toList();
    }

    public MinuteDto getMinute(String rawSymbol) {
        String symbol = Symbols.normalize(rawSymbol);
        QuoteDto quote = getQuote(symbol);
        long now = System.currentTimeMillis();
        Long lastSync = minuteSyncedAt.get(symbol);
        if (lastSync == null || now - lastSync >= minuteCacheSeconds * 1000L) {
            MarketDataClient.MinuteData data = client.fetchMinute(symbol);
            if (!data.isEmpty()) {
                try {
                    cacheWriter.replaceMinute(symbol, LocalDate.parse(data.date(), DateTimeFormatter.BASIC_ISO_DATE),
                            data.points());
                } catch (Exception e) {
                    log.warn("缓存分时数据失败 {}: {}", symbol, e.getMessage());
                }
            }
            minuteSyncedAt.put(symbol, now);
        }

        List<MinuteBar> bars = latestMinuteBars(symbol);
        if (bars.isEmpty()) {
            return new MinuteDto(symbol, quote.name(), "", quote.prevClose(), List.of());
        }
        List<MinutePointDto> points = bars.stream()
                .map(bar -> new MinutePointDto(
                        bar.getBarTime(),
                        bar.getPrice(),
                        bar.getAvgPrice() == null ? 0 : bar.getAvgPrice(),
                        bar.getVolume(),
                        bar.getAmount()
                ))
                .toList();
        return new MinuteDto(symbol, quote.name(), bars.get(0).getTradeDate().toString(), quote.prevClose(), points);
    }

    public List<KlinePointDto> getKline(String rawSymbol, int limit) {
        String symbol = Symbols.normalize(rawSymbol);
        int normalizedLimit = Math.max(30, Math.min(limit, 500));
        long now = System.currentTimeMillis();
        Long lastSync = klineSyncedAt.get(symbol);
        if (lastSync == null || now - lastSync >= klineCacheSeconds * 1000L) {
            List<KlinePointDto> fetched = client.fetchKline(symbol, klineCount);
            if (!fetched.isEmpty()) {
                try {
                    cacheWriter.replaceKline(symbol, fetched);
                } catch (Exception e) {
                    log.warn("缓存K线数据失败 {}: {}", symbol, e.getMessage());
                }
            }
            klineSyncedAt.put(symbol, now);
        }

        List<DailyKline> rows = klineRepository.findBySymbolOrderByTradeDateAsc(symbol);
        int from = Math.max(0, rows.size() - normalizedLimit);
        return rows.subList(from, rows.size()).stream()
                .map(row -> new KlinePointDto(
                        row.getTradeDate().toString(),
                        row.getOpen(),
                        row.getClose(),
                        row.getHigh(),
                        row.getLow(),
                        row.getVolume()
                ))
                .toList();
    }

    private List<MinuteBar> latestMinuteBars(String symbol) {
        return minuteBarRepository.findTop1BySymbolOrderByTradeDateDesc(symbol)
                .map(latest -> minuteBarRepository.findBySymbolAndTradeDateOrderByBarTimeAsc(
                        symbol, latest.getTradeDate()))
                .orElse(List.of());
    }
}
