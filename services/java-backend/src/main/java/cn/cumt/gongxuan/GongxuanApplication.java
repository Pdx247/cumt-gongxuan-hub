package cn.cumt.gongxuan;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.EnableScheduling;
import cn.cumt.gongxuan.config.AppProperties;

@SpringBootApplication
@EnableScheduling
@EnableConfigurationProperties(AppProperties.class)
public class GongxuanApplication {
    public static void main(String[] args) {
        SpringApplication.run(GongxuanApplication.class, args);
    }
}
