package com.w2g.stock.web.dto;

public record WatchlistEntryDto(
        String symbol,
        String code,
        String name,
        QuoteDto quote
) {
}
