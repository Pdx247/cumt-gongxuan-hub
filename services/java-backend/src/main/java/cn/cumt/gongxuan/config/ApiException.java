package cn.cumt.gongxuan.config;

import org.springframework.http.HttpStatus;

public class ApiException extends RuntimeException {
    private final HttpStatus status;

    public ApiException(HttpStatus status, String message) {
        super(message);
        this.status = status;
    }

    public ApiException(int statusCode, String message) {
        this(HttpStatus.valueOf(statusCode), message);
    }

    public HttpStatus getStatus() {
        return status;
    }
}
