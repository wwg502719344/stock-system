package com.w2g.stock.util;

import java.util.regex.Pattern;

public final class Symbols {

    private static final Pattern FULL_SYMBOL = Pattern.compile("^(sh|sz|bj)\\d{6}$");
    private static final Pattern CODE = Pattern.compile("^\\d{6}$");

    private Symbols() {
    }

    /**
     * 支持 600000 / sh600000 / SH600000 三种写法，统一为小写带市场前缀的格式。
     */
    public static String normalize(String raw) {
        if (raw == null) {
            throw new IllegalArgumentException("股票代码不能为空");
        }
        String value = raw.trim().toLowerCase();
        if (FULL_SYMBOL.matcher(value).matches()) {
            return value;
        }
        if (CODE.matcher(value).matches()) {
            char first = value.charAt(0);
            if (first == '6') {
                return "sh" + value;
            }
            if (first == '0' || first == '3') {
                return "sz" + value;
            }
            if (first == '4' || first == '8' || first == '9') {
                return "bj" + value;
            }
        }
        throw new IllegalArgumentException("无法识别的股票代码：" + raw);
    }

    public static String codeOf(String symbol) {
        return symbol != null && symbol.length() > 2 ? symbol.substring(2) : symbol;
    }
}
