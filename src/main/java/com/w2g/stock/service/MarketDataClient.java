package com.w2g.stock.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.w2g.stock.web.dto.KlinePointDto;
import com.w2g.stock.web.dto.MinutePointDto;
import com.w2g.stock.web.dto.QuoteDto;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestTemplate;

import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 行情数据接入：实时报价、分时、日K 来自腾讯财经，股票列表榜单来自新浪财经。
 */
@Component
public class MarketDataClient {

    private static final Logger log = LoggerFactory.getLogger(MarketDataClient.class);
    private static final Pattern QUOTE_PATTERN = Pattern.compile("v_([a-z]{2}\\d{6})=\"([^\"]*)\"");
    private static final Pattern SYMBOL_PATTERN = Pattern.compile("^(sh|sz|bj)\\d{6}$");
    private static final Charset GBK = Charset.forName("GBK");

    private final RestTemplate restTemplate;
    private final ObjectMapper objectMapper;

    @Value("${app.market.quote-url}")
    private String quoteUrl;

    @Value("${app.market.minute-url}")
    private String minuteUrl;

    @Value("${app.market.kline-url}")
    private String klineUrl;

    @Value("${app.market.sina-list-url}")
    private String sinaListUrl;

    public MarketDataClient(RestTemplate restTemplate, ObjectMapper objectMapper) {
        this.restTemplate = restTemplate;
        this.objectMapper = objectMapper;
    }

    public Map<String, QuoteDto> fetchQuotes(Collection<String> symbols) {
        List<String> targets = symbols.stream()
                .filter(Objects::nonNull)
                .map(String::toLowerCase)
                .filter(symbol -> SYMBOL_PATTERN.matcher(symbol).matches())
                .distinct()
                .toList();
        Map<String, QuoteDto> result = new LinkedHashMap<>();
        for (int from = 0; from < targets.size(); from += 50) {
            List<String> chunk = targets.subList(from, Math.min(from + 50, targets.size()));
            String url = quoteUrl + String.join(",", chunk);
            String body = getText(url, GBK);
            if (body == null || body.isBlank()) {
                continue;
            }
            Matcher matcher = QUOTE_PATTERN.matcher(body);
            while (matcher.find()) {
                QuoteDto quote = parseQuote(matcher.group(1), matcher.group(2));
                if (quote != null) {
                    result.put(quote.symbol(), quote);
                }
            }
        }
        return result;
    }

    public MinuteData fetchMinute(String symbol) {
        String url = minuteUrl + "?code=" + symbol + "&_=" + System.currentTimeMillis();
        byte[] bytes = getBytes(url);
        if (bytes == null) {
            return MinuteData.empty();
        }
        try {
            JsonNode root = objectMapper.readTree(bytes);
            JsonNode node = root.path("data").path(symbol).path("data");
            String date = node.path("date").asText("");
            JsonNode rows = node.path("data");
            List<MinutePointDto> points = new ArrayList<>();
            long prevVolume = 0;
            double prevAmount = 0;
            for (JsonNode row : rows) {
                String[] parts = row.asText("").trim().split("\\s+");
                if (parts.length < 4) {
                    continue;
                }
                long cumulativeVolume = (long) parseDouble(parts[2]);
                double cumulativeAmount = parseDouble(parts[3]);
                long volume = Math.max(0, cumulativeVolume - prevVolume);
                double amount = Math.max(0, cumulativeAmount - prevAmount);
                prevVolume = cumulativeVolume;
                prevAmount = cumulativeAmount;
                double price = parseDouble(parts[1]);
                double avgPrice = cumulativeVolume > 0 ? cumulativeAmount / (cumulativeVolume * 100.0) : price;
                points.add(new MinutePointDto(formatMinute(parts[0]), price, round(avgPrice), volume, round(amount)));
            }
            return new MinuteData(date, points);
        } catch (Exception e) {
            log.warn("解析分时数据失败 {}: {}", symbol, e.getMessage());
            return MinuteData.empty();
        }
    }

    public List<KlinePointDto> fetchKline(String symbol, int count) {
        String url = klineUrl + "?param=" + symbol + ",day,,," + count + ",qfq";
        byte[] bytes = getBytes(url);
        if (bytes == null) {
            return List.of();
        }
        try {
            JsonNode root = objectMapper.readTree(bytes);
            JsonNode node = root.path("data").path(symbol);
            JsonNode rows = node.path("qfqday");
            if (!rows.isArray() || rows.isEmpty()) {
                rows = node.path("day");
            }
            List<KlinePointDto> points = new ArrayList<>();
            for (JsonNode row : rows) {
                if (!row.isArray() || row.size() < 6) {
                    continue;
                }
                points.add(new KlinePointDto(
                        row.get(0).asText(),
                        row.get(1).asDouble(),
                        row.get(2).asDouble(),
                        row.get(3).asDouble(),
                        row.get(4).asDouble(),
                        (long) row.get(5).asDouble()
                ));
            }
            return points;
        } catch (Exception e) {
            log.warn("解析K线数据失败 {}: {}", symbol, e.getMessage());
            return List.of();
        }
    }

    public List<StockListRow> fetchStockListPage(int page, int num) {
        String url = sinaListUrl + "?page=" + page + "&num=" + num + "&sort=symbol&asc=1&node=hs_a";
        String text = getText(url, GBK);
        if (text == null || text.isBlank()) {
            return List.of();
        }
        try {
            JsonNode rows = objectMapper.readTree(text);
            List<StockListRow> result = new ArrayList<>();
            for (JsonNode row : rows) {
                String symbol = row.path("symbol").asText("");
                if (!SYMBOL_PATTERN.matcher(symbol).matches()) {
                    continue;
                }
                result.add(new StockListRow(
                        symbol,
                        row.path("code").asText(""),
                        row.path("name").asText(""),
                        symbol.substring(0, 2)
                ));
            }
            return result;
        } catch (Exception e) {
            log.warn("解析新浪股票列表失败: {}", e.getMessage());
            return List.of();
        }
    }

    public List<String> fetchRankingSymbols(String sort, boolean ascending, int count) {
        String url = sinaListUrl + "?page=1&num=" + count + "&sort=" + sort
                + "&asc=" + (ascending ? 1 : 0) + "&node=hs_a";
        String text = getText(url, GBK);
        if (text == null || text.isBlank()) {
            return List.of();
        }
        try {
            JsonNode rows = objectMapper.readTree(text);
            List<String> symbols = new ArrayList<>();
            for (JsonNode row : rows) {
                String symbol = row.path("symbol").asText("");
                if (SYMBOL_PATTERN.matcher(symbol).matches()) {
                    symbols.add(symbol);
                }
            }
            return symbols;
        } catch (Exception e) {
            log.warn("解析新浪榜单失败: {}", e.getMessage());
            return List.of();
        }
    }

    private QuoteDto parseQuote(String symbol, String payload) {
        String[] fields = payload.split("~", -1);
        if (fields.length < 40) {
            return null;
        }
        try {
            double amount = 0;
            String priceVolumeAmount = fields.length > 35 ? fields[35] : "";
            String[] parts = priceVolumeAmount.split("/");
            if (parts.length >= 3) {
                amount = parseDouble(parts[2]);
            }
            if (amount <= 0 && fields.length > 37) {
                amount = parseDouble(fields[37]) * 10_000;
            }
            return new QuoteDto(
                    symbol,
                    fields[1],
                    fields[2],
                    number(fields, 3),
                    number(fields, 4),
                    number(fields, 5),
                    number(fields, 33),
                    number(fields, 34),
                    number(fields, 31),
                    number(fields, 32),
                    (long) number(fields, 6),
                    amount,
                    number(fields, 38),
                    number(fields, 39),
                    number(fields, 46),
                    number(fields, 45),
                    number(fields, 44),
                    number(fields, 43),
                    number(fields, 47),
                    number(fields, 48),
                    formatTime(fields.length > 30 ? fields[30] : "")
            );
        } catch (Exception e) {
            log.warn("解析行情失败 {}: {}", symbol, e.getMessage());
            return null;
        }
    }

    private byte[] getBytes(String url) {
        try {
            return restTemplate.getForObject(url, byte[].class);
        } catch (Exception e) {
            log.warn("请求行情接口失败 {}: {}", url, e.getMessage());
            return null;
        }
    }

    private String getText(String url, Charset charset) {
        byte[] bytes = getBytes(url);
        return bytes == null ? null : new String(bytes, charset);
    }

    private static double number(String[] fields, int index) {
        return index < fields.length ? parseDouble(fields[index]) : 0;
    }

    private static double parseDouble(String value) {
        try {
            return Double.parseDouble(value.trim());
        } catch (Exception e) {
            return 0;
        }
    }

    private static String formatTime(String raw) {
        if (raw != null && raw.length() == 14) {
            return raw.substring(0, 4) + "-" + raw.substring(4, 6) + "-" + raw.substring(6, 8) + " "
                    + raw.substring(8, 10) + ":" + raw.substring(10, 12) + ":" + raw.substring(12, 14);
        }
        return raw == null ? "" : raw;
    }

    private static String formatMinute(String raw) {
        if (raw != null && raw.length() == 4) {
            return raw.substring(0, 2) + ":" + raw.substring(2, 4);
        }
        return raw == null ? "" : raw;
    }

    private static double round(double value) {
        return Math.round(value * 1000.0) / 1000.0;
    }

    public record StockListRow(String symbol, String code, String name, String market) {
    }

    public record MinuteData(String date, List<MinutePointDto> points) {
        public static MinuteData empty() {
            return new MinuteData("", List.of());
        }

        public boolean isEmpty() {
            return points == null || points.isEmpty();
        }
    }
}
