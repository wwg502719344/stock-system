CREATE TABLE IF NOT EXISTS stock (
    id         BIGINT       NOT NULL AUTO_INCREMENT,
    symbol     VARCHAR(16)  NOT NULL COMMENT '带市场前缀的代码，如 sh600000',
    code       VARCHAR(8)   NOT NULL COMMENT '股票代码',
    name       VARCHAR(32)  NOT NULL COMMENT '股票名称',
    market     VARCHAR(4)   NOT NULL COMMENT '市场：sh/sz/bj',
    updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_stock_symbol (symbol),
    KEY idx_stock_code (code),
    KEY idx_stock_name (name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT 'A股股票列表';

CREATE TABLE IF NOT EXISTS watchlist (
    id         BIGINT      NOT NULL AUTO_INCREMENT,
    symbol     VARCHAR(16) NOT NULL COMMENT '股票代码',
    created_at DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_watchlist_symbol (symbol)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT '自选股';

CREATE TABLE IF NOT EXISTS daily_kline (
    id          BIGINT        NOT NULL AUTO_INCREMENT,
    symbol      VARCHAR(16)   NOT NULL,
    trade_date  DATE          NOT NULL,
    open_price  DECIMAL(12, 3) NOT NULL,
    close_price DECIMAL(12, 3) NOT NULL,
    high_price  DECIMAL(12, 3) NOT NULL,
    low_price   DECIMAL(12, 3) NOT NULL,
    volume      BIGINT        NOT NULL DEFAULT 0 COMMENT '成交量（手）',
    PRIMARY KEY (id),
    UNIQUE KEY uk_kline_symbol_date (symbol, trade_date)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT '日K线（前复权）缓存';

CREATE TABLE IF NOT EXISTS minute_bar (
    id          BIGINT         NOT NULL AUTO_INCREMENT,
    symbol      VARCHAR(16)    NOT NULL,
    trade_date  DATE           NOT NULL,
    bar_time    VARCHAR(8)     NOT NULL COMMENT 'HH:mm',
    price       DECIMAL(12, 3) NOT NULL,
    avg_price   DECIMAL(12, 3) NULL,
    volume      BIGINT         NOT NULL DEFAULT 0 COMMENT '分钟成交量（手）',
    amount      DECIMAL(20, 2) NOT NULL DEFAULT 0 COMMENT '分钟成交额（元）',
    PRIMARY KEY (id),
    UNIQUE KEY uk_minute_symbol_date_time (symbol, trade_date, bar_time)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT '分时数据缓存';

CREATE TABLE IF NOT EXISTS holding (
    id          BIGINT        NOT NULL AUTO_INCREMENT,
    symbol      VARCHAR(16)   NOT NULL COMMENT '股票代码',
    cost        DECIMAL(12, 3) NOT NULL COMMENT '持仓成本价',
    shares      BIGINT        NOT NULL COMMENT '持仓股数',
    stop_mode   VARCHAR(16)   NOT NULL COMMENT '止损模式: pct/ma5/ma10/ma20/low20',
    stop_value  DECIMAL(8, 2) NULL COMMENT '百分比模式下的数值，如 5.0',
    created_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_holding_symbol (symbol)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT '持仓管理';
