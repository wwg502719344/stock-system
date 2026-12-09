package com.w2g.stock.service;

import com.w2g.stock.web.dto.KlinePointDto;
import com.w2g.stock.web.dto.MinutePointDto;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.List;

/**
 * 行情缓存写入器，独立成 Bean 以便使用事务。
 */
@Component
public class MarketCacheWriter {

    private final JdbcTemplate jdbcTemplate;

    public MarketCacheWriter(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    @Transactional
    public void replaceMinute(String symbol, LocalDate tradeDate, List<MinutePointDto> points) {
        jdbcTemplate.update("delete from minute_bar where symbol = ? and trade_date = ?", symbol, tradeDate);
        jdbcTemplate.batchUpdate("""
                        insert into minute_bar(symbol, trade_date, bar_time, price, avg_price, volume, amount)
                        values(?, ?, ?, ?, ?, ?, ?)
                        """,
                points.stream()
                        .map(point -> new Object[]{
                                symbol, tradeDate, point.time(), point.price(), point.avgPrice(),
                                point.volume(), point.amount()
                        })
                        .toList());
    }

    @Transactional
    public void replaceKline(String symbol, List<KlinePointDto> points) {
        jdbcTemplate.update("delete from daily_kline where symbol = ?", symbol);
        jdbcTemplate.batchUpdate("""
                        insert into daily_kline(symbol, trade_date, open_price, close_price, high_price, low_price, volume)
                        values(?, ?, ?, ?, ?, ?, ?)
                        """,
                points.stream()
                        .map(point -> new Object[]{
                                symbol, LocalDate.parse(point.date()), point.open(), point.close(),
                                point.high(), point.low(), point.volume()
                        })
                        .toList());
    }
}
