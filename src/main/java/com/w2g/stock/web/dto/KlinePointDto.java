package com.w2g.stock.web.dto;

public record KlinePointDto(
        String date,
        double open,
        double close,
        double high,
        double low,
        long volume
) {
}
