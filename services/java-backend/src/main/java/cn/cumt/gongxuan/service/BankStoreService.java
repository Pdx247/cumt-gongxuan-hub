package cn.cumt.gongxuan.service;

import cn.cumt.gongxuan.config.ApiException;
import cn.cumt.gongxuan.config.AppProperties;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

@Service
public class BankStoreService {
    private static final Pattern SAFE_SLUG = Pattern.compile("^[a-zA-Z0-9_-]{1,120}$");

    private record CachedValue<T>(long mtimeMs, T value) {}

    private final AppProperties props;
    private final ObjectMapper mapper;
    private final Map<Path, CachedValue<?>> cache = new ConcurrentHashMap<>();

    public BankStoreService(AppProperties props, ObjectMapper mapper) {
        this.props = props;
        this.mapper = mapper;
    }

    @SuppressWarnings("unchecked")
    public List<Map<String, Object>> listBanks() {
        Path idx = props.bankDir().resolve("index.json");
        if (!Files.isRegularFile(idx)) return List.of();
        try {
            long mtime = Files.getLastModifiedTime(idx).toMillis();
            CachedValue<?> hit = cache.get(idx);
            if (hit != null && hit.mtimeMs() == mtime) {
                return (List<Map<String, Object>>) hit.value();
            }
            Object parsed = mapper.readValue(idx.toFile(), Object.class);
            List<Map<String, Object>> list;
            if (parsed instanceof List<?> rawList) {
                list = (List<Map<String, Object>>) rawList;
            } else if (parsed instanceof Map<?, ?> m && m.get("courses") instanceof List<?> rawCourses) {
                list = (List<Map<String, Object>>) rawCourses;
            } else {
                list = List.of();
            }
            cache.put(idx, new CachedValue<>(mtime, list));
            return list;
        } catch (Exception e) {
            return List.of();
        }
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> getBank(String slug) {
        validateSlug(slug);
        Path file = props.bankDir().resolve(slug + ".json").normalize();
        if (!file.startsWith(props.bankDir()) || !Files.isRegularFile(file)) {
            throw new ApiException(HttpStatus.NOT_FOUND, "未找到该题库");
        }
        try {
            long mtime = Files.getLastModifiedTime(file).toMillis();
            CachedValue<?> hit = cache.get(file);
            if (hit != null && hit.mtimeMs() == mtime) {
                return (Map<String, Object>) hit.value();
            }
            Map<String, Object> data = mapper.readValue(file.toFile(), new TypeReference<>() {});
            cache.put(file, new CachedValue<>(mtime, data));
            return data;
        } catch (ApiException ae) {
            throw ae;
        } catch (Exception e) {
            throw new ApiException(HttpStatus.INTERNAL_SERVER_ERROR, "读取题库失败");
        }
    }

    @SuppressWarnings("unchecked")
    public List<Map<String, Object>> getBankQuestions(String slug) {
        Map<String, Object> bank = getBank(slug);
        Object qs = bank.get("questions");
        if (qs instanceof List<?> list) {
            return (List<Map<String, Object>>) list;
        }
        return List.of();
    }

    public String getBankCourseName(String slug) {
        for (Map<String, Object> item : listBanks()) {
            if (slug.equals(item.get("slug"))) {
                Object c = item.get("course");
                return c != null ? String.valueOf(c) : slug;
            }
        }
        return slug;
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> lookupExams(String rawStudentId) {
        String sid = rawStudentId == null ? "" : rawStudentId.trim().replaceAll("\\s+", "");
        if (!sid.matches("^[0-9A-Za-z]{6,20}$")) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "请输入正确的学号（6-20位字母或数字）");
        }
        Path file = props.resolvedExamScheduleFile();
        if (!Files.isRegularFile(file)) {
            return Map.of("studentId", sid, "exams", List.of(), "found", false);
        }
        try {
            long mtime = Files.getLastModifiedTime(file).toMillis();
            CachedValue<?> hit = cache.get(file);
            Map<String, Object> root;
            if (hit != null && hit.mtimeMs() == mtime) {
                root = (Map<String, Object>) hit.value();
            } else {
                root = mapper.readValue(file.toFile(), new TypeReference<>() {});
                cache.put(file, new CachedValue<>(mtime, root));
            }
            Object studentsObj = root.get("students");
            if (studentsObj instanceof Map<?, ?> studentsMap) {
                Object record = studentsMap.get(sid);
                if (record == null) record = studentsMap.get(sid.toUpperCase());
                if (record instanceof Map<?, ?> rm) {
                    Map<String, Object> out = new LinkedHashMap<>();
                    rm.forEach((k, v) -> out.put(String.valueOf(k), v));
                    out.putIfAbsent("studentId", sid);
                    out.put("found", true);
                    return out;
                }
            }
            return Map.of("studentId", sid, "exams", List.of(), "found", false);
        } catch (Exception e) {
            return Map.of("studentId", sid, "exams", List.of(), "found", false);
        }
    }

    public void validateSlug(String slug) {
        if (slug == null || !SAFE_SLUG.matcher(slug).matches()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "无效的题库标识");
        }
    }
}
