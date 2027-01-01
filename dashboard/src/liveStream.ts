import { getStoredAdminToken } from "./api";

interface LiveHandlers {
    onConnectionChange?: (connected: boolean) => void;
    onMessage: (type: string, payload: any) => void;
}

const RetryDelayMs = 3000;

// Reads /api/live with fetch because EventSource cannot send the admin token.
// Returns a function that closes the stream.
export function openLiveStream(siteId: string, { onConnectionChange, onMessage }: LiveHandlers): () => void {
    const controller = new AbortController();
    let retryTimer: number | undefined;

    const dispatch = (block: string) => {
        let type = "message";
        const data: string[] = [];
        for (const line of block.split("\n")) {
            if (line.startsWith("event:")) type = line.slice(6).trim();
            else if (line.startsWith("data:")) data.push(line.slice(5).trim());
        }
        if (data.length === 0) return;
        try {
            onMessage(type, JSON.parse(data.join("\n")));
        } catch {
            // ignore malformed messages
        }
    };

    const connect = async () => {
        try {
            const token = getStoredAdminToken();
            const res = await fetch(`/api/live?site_id=${encodeURIComponent(siteId)}`, {
                headers: token ? { Authorization: `Bearer ${token}` } : {},
                signal: controller.signal,
            });
            if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
            onConnectionChange?.(true);
            const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
            let buffer = "";
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += value;
                const blocks = buffer.split("\n\n");
                buffer = blocks.pop() ?? "";
                blocks.forEach(dispatch);
            }
        } catch {
            // reconnect below
        }
        if (controller.signal.aborted) return;
        onConnectionChange?.(false);
        retryTimer = window.setTimeout(connect, RetryDelayMs);
    };

    connect();
    return () => {
        controller.abort();
        window.clearTimeout(retryTimer);
    };
}
