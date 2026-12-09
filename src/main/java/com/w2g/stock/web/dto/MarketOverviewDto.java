package com.w2g.stock.web.dto;

import java.util.List;

public record MarketOverviewDto(
        List<QuoteDto> indices,
        List<QuoteDto> gainers,
        List<QuoteDto> losers
) {
}
