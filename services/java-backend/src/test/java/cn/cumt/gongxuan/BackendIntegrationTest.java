package cn.cumt.gongxuan;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
class BackendIntegrationTest {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired JdbcTemplate jdbc;

    private static Path tempDataDir;

    @BeforeAll
    static void setupSampleBanks() throws Exception {
        tempDataDir = Files.createTempDirectory("gongxuan-java-it-");
        Path banksDir = tempDataDir.resolve("question-banks");
        Files.createDirectories(banksDir);
        String indexJson = """
                [
                  {
                    "slug": "test-microecon",
                    "course": "微观经济学",
                    "sourceFile": "microecon.json",
                    "generatedAt": "2026-11-29T00:00:00Z",
                    "questionCount": 2
                  }
                ]
                """;
        String bankJson = """
                {
                  "slug": "test-microecon",
                  "course": "微观经济学",
                  "sourceFile": "microecon.json",
                  "generatedAt": "2026-11-29T00:00:00Z",
                  "questionCount": 2,
                  "questions": [
                    {
                      "id": "q1",
                      "section": "第一章",
                      "type": "single_choice",
                      "question": "需求定理表明价格与需求量呈什么关系？",
                      "options": {"A": "正相关", "B": "反相关"},
                      "answers": ["B"]
                    },
                    {
                      "id": "q2",
                      "section": "第一章",
                      "type": "true_false",
                      "question": "边际效用总是递增的。",
                      "options": {"A": "正确", "B": "错误"},
                      "answers": ["B"]
                    }
                  ]
                }
                """;
        Files.writeString(banksDir.resolve("index.json"), indexJson);
        Files.writeString(banksDir.resolve("test-microecon.json"), bankJson);
        System.setProperty("gongxuan.data-dir", tempDataDir.toString());
        System.setProperty("gongxuan.super-admin-emails", "admin@cumt.edu.cn");
    }

    @Test
    void fullEndToEndWorkflow() throws Exception {
        // Ensure clean isolated test database before test run
        jdbc.execute("TRUNCATE users, metadata, feedback, comment_votes, student_verify_challenges CASCADE");

        // 1. Health & Public Stats
        mvc.perform(get("/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.ok").value(true))
                .andExpect(jsonPath("$.engine").value("spring-boot-java21"));

        // 2. Register Alice (super admin) and Bob (regular student)
        String suffix = String.valueOf(System.nanoTime());
        String aliceEmail = "admin@cumt.edu.cn";
        String bobEmail = "bob-" + suffix + "@cumt.edu.cn";

        // Ensure clean state for alice if re-running tests
        jdbc.update("DELETE FROM users WHERE LOWER(email) = LOWER(?)", aliceEmail);

        Cookie aliceCookie = registerAndGetCookie(aliceEmail, "AliceAdmin", "pass123456");
        Cookie bobCookie = registerAndGetCookie(bobEmail, "BobStudent", "pass123456");

        // Verify /auth/me & role
        MvcResult aliceMeRes = mvc.perform(get("/auth/me").cookie(aliceCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.isAdmin").value(true))
                .andExpect(jsonPath("$.user.isSuperAdmin").value(true))
                .andReturn();
        String aliceId = mapper.readTree(aliceMeRes.getResponse().getContentAsString()).path("user").path("id").asText();

        MvcResult bobMeRes = mvc.perform(get("/auth/me").cookie(bobCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.name").value("BobStudent"))
                .andReturn();
        String bobId = mapper.readTree(bobMeRes.getResponse().getContentAsString()).path("user").path("id").asText();

        // 3. Login with wrong password fails with 401; correct password succeeds
        mvc.perform(post("/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("email", bobEmail, "password", "wrongpass"))))
                .andExpect(status().isUnauthorized());

        mvc.perform(post("/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("email", bobEmail, "password", "pass123456"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.id").value(bobId));

        // 4. Announcement: Bob gets 403, Alice updates successfully
        mvc.perform(put("/admin/announcement")
                        .cookie(bobCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("enabled", true, "text", "hack"))))
                .andExpect(status().isForbidden());

        mvc.perform(put("/admin/announcement")
                        .cookie(aliceCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("enabled", true, "text", "Java 后端测试公告", "tone", "info"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.enabled").value(true));

        mvc.perform(get("/announcement"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.text").value("Java 后端测试公告"));

        // 5. Banks, Practice Attempts, Progress, Leaderboard, Favorites & Question Meta
        mvc.perform(get("/banks"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].slug").value("test-microecon"));

        mvc.perform(post("/banks/test-microecon/attempts")
                        .cookie(bobCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("questionId", "q1"))))
                .andExpect(status().isOk());

        mvc.perform(get("/banks/test-microecon/my-progress").cookie(bobCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.answered").value(1))
                .andExpect(jsonPath("$.total").value(2));

        mvc.perform(get("/banks/test-microecon/leaderboard").cookie(bobCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.myRank.rank").value(1))
                .andExpect(jsonPath("$.myRank.completionRate").value(50));

        mvc.perform(post("/banks/test-microecon/questions/q1/favorite")
                        .cookie(bobCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("favorited", true))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.favoriteCount").value(1));

        // 6. Nested Course Comment + Vote + Auto-Notification to Parent Author
        MvcResult rootCmtRes = mvc.perform(post("/banks/test-microecon/comments")
                        .cookie(bobCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("content", "这门课原题率很高！"))))
                .andExpect(status().isOk())
                .andReturn();
        String rootCmtId = mapper.readTree(rootCmtRes.getResponse().getContentAsString()).path("comment").path("id").asText();

        mvc.perform(post("/banks/test-microecon/comments")
                        .cookie(aliceCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("content", "收到，已补充解析", "parentId", rootCmtId))))
                .andExpect(status().isOk());

        mvc.perform(post("/comments/vote")
                        .cookie(aliceCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("targetId", "cmt:" + rootCmtId, "value", 1))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.score").value(1));

        // Bob should have 1 unread reply notification from Alice
        mvc.perform(get("/messages/unread-count").cookie(bobCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.notificationUnread").value(1));

        // 7. Red/Black Report + Summary
        mvc.perform(post("/red-black/reports")
                        .cookie(bobCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("slug", "test-microecon", "verdict", "red", "hitRate", 92, "semester", "2026秋"))))
                .andExpect(status().isOk());

        mvc.perform(get("/red-black"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bankBadges.test-microecon.board").value("red"));

        // 8. Issues CRUD + Upvote + Nested Comment
        MvcResult issueRes = mvc.perform(post("/issues")
                        .cookie(bobCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("title", "第2题解析可优化", "body", "建议补充公式", "label", "errata", "bankSlug", "test-microecon"))))
                .andExpect(status().isOk())
                .andReturn();
        long issueNum = mapper.readTree(issueRes.getResponse().getContentAsString()).path("issue").path("num").asLong();

        mvc.perform(post("/issues/" + issueNum + "/upvote").cookie(aliceCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.upvoted").value(true))
                .andExpect(jsonPath("$.upvoteCount").value(1));

        mvc.perform(post("/issues/" + issueNum + "/comments")
                        .cookie(aliceCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("content", "已修复"))))
                .andExpect(status().isOk());

        // 9. Direct Messages 1v1 Chat
        mvc.perform(post("/dm/threads/" + bobId)
                        .cookie(aliceCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("content", "你好 Bob，感谢反馈！"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message.senderId").value(aliceId));

        mvc.perform(get("/messages/unread-count").cookie(bobCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.dmUnread").value(1));

        mvc.perform(get("/dm/threads/" + aliceId).cookie(bobCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.messages[0].content").value("你好 Bob，感谢反馈！"));

        // Reading thread clears DM unread count
        mvc.perform(get("/messages/unread-count").cookie(bobCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.dmUnread").value(0));

        // 10. Mock Exam + Category + Memory Deck + Student Verification
        mvc.perform(post("/banks/test-microecon/mock-exams")
                        .cookie(bobCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("score", 88, "correctCount", 44, "wrongCount", 6, "totalCount", 50, "gradableCount", 50, "durationSeconds", 420))))
                .andExpect(status().isOk());

        mvc.perform(get("/banks/test-microecon/mock-exams").cookie(bobCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.stats.bestScore").value(88));

        MvcResult catRes = mvc.perform(post("/banks/test-microecon/categories")
                        .cookie(bobCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("name", "高频易错", "color", "rose", "visibility", "public"))))
                .andExpect(status().isOk())
                .andReturn();
        String catId = mapper.readTree(catRes.getResponse().getContentAsString()).path("category").path("id").asText();

        mvc.perform(put("/banks/test-microecon/categories/" + catId + "/questions/q1").cookie(bobCookie))
                .andExpect(status().isOk());

        mvc.perform(get("/banks/test-microecon/categories").cookie(aliceCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.categories[0].id").value(catId))
                .andExpect(jsonPath("$.categories[0].questionCount").value(1));

        // Student verification challenge + confirm
        String testSid = "0824" + suffix.substring(Math.max(0, suffix.length() - 4));
        MvcResult svSend = mvc.perform(post("/auth/student-verify/send-code")
                        .cookie(bobCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("studentId", testSid))))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode svNode = mapper.readTree(svSend.getResponse().getContentAsString());
        mvc.perform(post("/auth/student-verify/confirm")
                        .cookie(bobCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "challengeId", svNode.path("challengeId").asText(),
                                "code", svNode.path("testCode").asText()
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.isCumtVerified").value(true));

        // 11. Admin users list
        mvc.perform(get("/admin/users").cookie(aliceCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").isNumber());

        // 12. Logout invalidates session
        mvc.perform(post("/auth/logout").cookie(bobCookie))
                .andExpect(status().isOk());
        mvc.perform(get("/auth/me").cookie(bobCookie))
                .andExpect(status().isUnauthorized());
    }

    private Cookie registerAndGetCookie(String email, String name, String password) throws Exception {
        MvcResult res = mvc.perform(post("/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("email", email, "name", name, "password", password))))
                .andExpect(status().isOk())
                .andReturn();
        String setCookie = res.getResponse().getHeader("Set-Cookie");
        assertThat(setCookie).contains("zhixuan_session=");
        String rawVal = setCookie.split(";")[0].split("=", 2)[1];
        return new Cookie("zhixuan_session", rawVal);
    }
}
