package com.w2g.stock.web.dto;

public record SearchItemDto(
        String symbol,
        String code,
        String name
) {
}
