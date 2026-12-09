package com.w2g.stock.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestTemplate;

import java.net.Proxy;

@Configuration
public class HttpClientConfig {

    /**
     * 直连行情站点：显式禁用系统代理，避免本地代理软件拦截请求。
     */
    @Bean
    public RestTemplate restTemplate() {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(8000);
        factory.setReadTimeout(15000);
        factory.setProxy(Proxy.NO_PROXY);
        return new RestTemplate(factory);
    }
}
