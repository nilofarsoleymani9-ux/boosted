// netlify-edge/handler.js

// Fetch origin server address from env,
// default is a dummy placeholder – configure via Netlify dashboard.
const ORIGIN_URL = Netlify.env.get("ORIGIN_URL") || "https://fallback-origin.example.com";

export default async function relayHandler(request, context) {
  try {
    const parsedUrl = new URL(request.url);
    // Attach original path and query string
    const queryPath = parsedUrl.pathname + parsedUrl.search;
    const targetUrl = new URL(queryPath, ORIGIN_URL).toString();

    // Clone and sanitize incoming headers
    const forwardHeaders = new Headers(request.headers);
    forwardHeaders.delete("host");
    forwardHeaders.delete("x-forwarded-proto");
    forwardHeaders.delete("x-forwarded-host");

    // Build the fetch to origin – request body is streamed as-is
    const outgoingRequest = new Request(targetUrl, {
      method: request.method,
      headers: forwardHeaders,
      body: request.body,
      redirect: "manual",
      duplex: "half", // Essential for streaming request bodies without buffering/dropping
    });

    // Dispatch to origin
    const originResponse = await fetch(outgoingRequest);

    // Strip hop-by-hop headers from the response but maintain connection
    const outgoingHeaders = new Headers();
    for (const [key, value] of originResponse.headers.entries()) {
      const lower = key.toLowerCase();
      // Keep everything except transfer-encoding which the platform handles
      if (lower === "transfer-encoding") continue;
      outgoingHeaders.set(key, value);
    }
    
    // Explicitly ask the client/platform to keep the connection open
    outgoingHeaders.set("Connection", "keep-alive");
    outgoingHeaders.set("Keep-Alive", "timeout=600");
    // Prevent intermediate caches from buffering the stream
    outgoingHeaders.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    outgoingHeaders.set("Pragma", "no-cache");

    // Stream the origin response back
    return new Response(originResponse.body, {
      status: originResponse.status,
      statusText: originResponse.statusText,
      headers: outgoingHeaders,
    });
  } catch (err) {
    console.error("origin relay failure:", err);
    return new Response(`Relay Unavailable`, { status: 502 });
  }
}
