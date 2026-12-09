package com.w2g.stock.web.dto;

import java.util.List;

public record MinuteDto(
        String symbol,
        String name,
        String date,
        double prevClose,
        List<MinutePointDto> points
) {
}
