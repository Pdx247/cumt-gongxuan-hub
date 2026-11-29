package cn.cumt.gongxuan.security;

import cn.cumt.gongxuan.config.AppProperties;
import org.bouncycastle.crypto.generators.SCrypt;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;

@Service
public class PasswordService {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final HexFormat HEX = HexFormat.of();
    private final AppProperties props;

    public PasswordService(AppProperties props) {
        this.props = props;
    }

    public String randomHex(int bytes) {
        byte[] buf = new byte[bytes];
        RANDOM.nextBytes(buf);
        return HEX.formatHex(buf);
    }

    public String randomBase64Url(int bytes) {
        byte[] buf = new byte[bytes];
        RANDOM.nextBytes(buf);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(buf);
    }

    /**
     * Matches Node.js crypto.scrypt(password, salt, 64) default parameters: N=16384, r=8, p=1, dkLen=64.
     */
    public String hashPassword(String password, String salt) {
        byte[] derived = SCrypt.generate(
                password.getBytes(StandardCharsets.UTF_8),
                salt.getBytes(StandardCharsets.UTF_8),
                16384,
                8,
                1,
                64
        );
        return HEX.formatHex(derived);
    }

    public boolean verifyPassword(String password, String salt, String expectedHash) {
        if (password == null || salt == null || expectedHash == null) return false;
        String actual = hashPassword(password, salt);
        return safeEquals(actual, expectedHash);
    }

    public String tokenHash(String token) {
        String secret = props.getAuthSecret();
        try {
            if (secret != null && !secret.isBlank()) {
                Mac mac = Mac.getInstance("HmacSHA256");
                mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
                return HEX.formatHex(mac.doFinal(token.getBytes(StandardCharsets.UTF_8)));
            }
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HEX.formatHex(md.digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException("Hash calculation failed", e);
        }
    }

    public boolean safeEquals(String a, String b) {
        if (a == null || b == null) return false;
        return MessageDigest.isEqual(
                a.getBytes(StandardCharsets.UTF_8),
                b.getBytes(StandardCharsets.UTF_8)
        );
    }
}
