package com.w2g.stock.web.dto;

public record MinutePointDto(
        String time,
        double price,
        double avgPrice,
        long volume,
        double amount
) {
}
