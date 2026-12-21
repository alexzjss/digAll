import { NextResponse } from "next/server";

function corsHeaders(request: Request, methods: string): Headers {
  const headers = new Headers();
  const origin = request.headers.get("origin");
  const allowed = (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const vary = new Set((headers.get("Vary") ?? "").split(",").map((value) => value.trim()).filter(Boolean));
  vary.add("Origin");
  headers.set("Vary", [...vary].join(", "));

  if (origin && allowed.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Credentials", "true");
    headers.set("Access-Control-Allow-Methods", methods);
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    headers.set("Access-Control-Max-Age", "600");
  }
  return headers;
}

export function withCors(request: Request, response: Response, methods: string): NextResponse {
  const headers = new Headers(response.headers);
  const cors = corsHeaders(request, methods);
  cors.forEach((value, key) => {
    if (key.toLowerCase() === "vary") {
      const vary = new Set(
        [...(headers.get("Vary") ?? "").split(","), ...value.split(",")]
          .map((entry) => entry.trim())
          .filter(Boolean),
      );
      headers.set("Vary", [...vary].join(", "));
    } else {
      headers.set(key, value);
    }
  });
  return new NextResponse(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function corsPreflight(request: Request, methods: string): NextResponse {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request, methods) });
}
