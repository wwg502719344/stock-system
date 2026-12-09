package com.w2g.stock.web.dto;

public record QuoteDto(
        String symbol,
        String name,
        String code,
        double price,
        double prevClose,
        double open,
        double high,
        double low,
        double change,
        double changePercent,
        long volume,
        double amount,
        double turnoverRate,
        double pe,
        double pb,
        double marketCap,
        double floatCap,
        double amplitude,
        double upLimit,
        double downLimit,
        String time
) {
}
