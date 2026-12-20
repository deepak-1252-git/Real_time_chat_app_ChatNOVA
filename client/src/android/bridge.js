import { Capacitor, registerPlugin } from "@capacitor/core";

export const android = Capacitor.getPlatform() === "android";
export const nativeSession = registerPlugin("NativeSession");

// The plugin consumes refresh credentials before anything crosses the bridge.
export async function androidRequest(action, body) {
    const reply = await nativeSession.request({ action, body: body || {} });
    return new Response(reply.status === 204 ? null : JSON.stringify(reply.data), {
        status: reply.status, headers: { "Content-Type": "application/json" }
    });
}
