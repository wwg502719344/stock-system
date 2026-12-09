package com.w2g.stock.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.w2g.stock.repository.StockRepository;
import com.w2g.stock.web.dto.SearchItemDto;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

@Service
public class StockCatalogService implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(StockCatalogService.class);

    private final StockRepository stockRepository;
    private final JdbcTemplate jdbcTemplate;
    private final MarketDataClient marketDataClient;
    private final ObjectMapper objectMapper;

    public StockCatalogService(StockRepository stockRepository,
                               JdbcTemplate jdbcTemplate,
                               MarketDataClient marketDataClient,
                               ObjectMapper objectMapper) {
        this.stockRepository = stockRepository;
        this.jdbcTemplate = jdbcTemplate;
        this.marketDataClient = marketDataClient;
        this.objectMapper = objectMapper;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (stockRepository.count() == 0) {
            int loaded = loadSeed();
            log.info("股票列表为空，已从本地种子数据导入 {} 只股票", loaded);
        } else {
            log.info("股票列表已存在，共 {} 只股票", stockRepository.count());
        }
    }

    public List<SearchItemDto> search(String keyword) {
        if (keyword == null || keyword.isBlank()) {
            return List.of();
        }
        String q = keyword.trim().toLowerCase();
        return stockRepository.search(q, PageRequest.of(0, 20)).stream()
                .map(stock -> new SearchItemDto(stock.getSymbol(), stock.getCode(), stock.getName()))
                .toList();
    }

    /**
     * 从新浪财经重新同步全量 A 股列表，用于更新新股/更名信息。
     */
    public int syncFromSina() {
        int total = 0;
        for (int page = 1; page <= 100; page++) {
            List<MarketDataClient.StockListRow> rows = marketDataClient.fetchStockListPage(page, 100);
            if (rows.isEmpty()) {
                break;
            }
            List<Object[]> batch = new ArrayList<>(rows.size());
            for (MarketDataClient.StockListRow row : rows) {
                batch.add(new Object[]{row.symbol(), row.code(), row.name(), row.market()});
            }
            jdbcTemplate.batchUpdate("""
                    insert into stock(symbol, code, name, market) values(?, ?, ?, ?)
                    on duplicate key update code = values(code), name = values(name), market = values(market)
                    """, batch);
            total += rows.size();
        }
        log.info("股票列表同步完成，共处理 {} 条", total);
        return total;
    }

    private int loadSeed() {
        ClassPathResource resource = new ClassPathResource("data/stocks-seed.json");
        try (InputStream input = resource.getInputStream()) {
            List<SeedStock> seeds = objectMapper.readValue(input, new TypeReference<List<SeedStock>>() {
            });
            List<Object[]> batch = new ArrayList<>(seeds.size());
            for (SeedStock seed : seeds) {
                batch.add(new Object[]{seed.symbol(), seed.code(), seed.name(), seed.market()});
            }
            jdbcTemplate.batchUpdate("insert ignore into stock(symbol, code, name, market) values(?, ?, ?, ?)", batch);
            return seeds.size();
        } catch (Exception e) {
            log.error("导入股票种子数据失败", e);
            return 0;
        }
    }

    public record SeedStock(String symbol, String code, String name, String market) {
    }
}
