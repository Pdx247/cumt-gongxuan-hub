package cn.cumt.gongxuan.realtime;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.Instant;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArraySet;

@Component
public class LiveEventHub {

    public static final class Client {
        final SseEmitter emitter;
        final String userId;

        Client(SseEmitter emitter, String userId) {
            this.emitter = emitter;
            this.userId = userId;
        }
    }

    private final Set<Client> clients = new CopyOnWriteArraySet<>();

    public SseEmitter connect(String userId) {
        SseEmitter emitter = new SseEmitter(0L);
        Client client = new Client(emitter, userId);
        clients.add(client);

        Runnable cleanup = () -> clients.remove(client);
        emitter.onCompletion(cleanup);
        emitter.onTimeout(cleanup);
        emitter.onError(err -> cleanup.run());

        try {
            emitter.send(SseEmitter.event()
                    .name("connected")
                    .data(Map.of(
                            "connected", true,
                            "serverTime", Instant.now().toString(),
                            "engine", "spring-boot-java21"
                    )));
        } catch (IOException e) {
            clients.remove(client);
        }
        return emitter;
    }

    public void broadcast(String eventName, Object payload) {
        for (Client client : clients) {
            send(client, eventName, payload);
        }
    }

    public void sendToUser(String userId, String eventName, Object payload) {
        if (userId == null || userId.isBlank()) return;
        for (Client client : clients) {
            if (userId.equals(client.userId)) {
                send(client, eventName, payload);
            }
        }
    }

    public int activeConnectionCount() {
        return clients.size();
    }

    @Scheduled(fixedRate = 25000)
    public void sendHeartbeats() {
        if (clients.isEmpty()) return;
        for (Client client : clients) {
            try {
                client.emitter.send(SseEmitter.event().comment("ping"));
            } catch (IOException e) {
                clients.remove(client);
            }
        }
    }

    private void send(Client client, String eventName, Object payload) {
        try {
            client.emitter.send(SseEmitter.event().name(eventName).data(payload));
        } catch (IOException e) {
            clients.remove(client);
        }
    }
}
