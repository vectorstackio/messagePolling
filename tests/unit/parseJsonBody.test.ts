import { describe, expect, it, vi } from "vitest"

import { parseJsonBody } from "@/lib/http/parseJsonBody"

const encoder = new TextEncoder()

function createRequest(
  body: string,
  headers: Record<string, string> = {}
): Request {
  return new Request("http://localhost/api/test", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body,
  })
}

function createStreamRequest(
  chunks: Uint8Array[],
  headers: Record<string, string> = {}
): Request {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk)
      }

      controller.close()
    },
  })

  const options: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: stream,
    duplex: "half",
  }

  return new Request(
    "http://localhost/api/test",
    options
  )
}

describe("parseJsonBody", () => {
  describe("valid JSON", () => {
    it("parses a JSON object", async () => {
      const request = createRequest('{"name":"test"}')

      expect(await parseJsonBody(request, 1024)).toEqual({
        name: "test",
      })
    })

    it("parses a JSON array", async () => {
      const request = createRequest("[1,2,3]")

      expect(await parseJsonBody(request, 1024)).toEqual([
        1, 2, 3,
      ])
    })

    it("parses JSON null", async () => {
      const request = createRequest("null")

      expect(await parseJsonBody(request, 1024)).toBeNull()
    })

    it("accepts a body exactly equal to the limit", async () => {
      const body = '{"name":"test"}'
      const request = createRequest(body)

      expect(
        await parseJsonBody(
          request,
          encoder.encode(body).byteLength
        )
      ).toEqual({
        name: "test",
      })
    })

    it("accepts a valid Content-Length header", async () => {
      const body = '{"name":"test"}'

      const request = createRequest(body, {
        "Content-Length": String(
          encoder.encode(body).byteLength
        ),
      })

      expect(await parseJsonBody(request, 1024)).toEqual({
        name: "test",
      })
    })
  })

  describe("request size limits", () => {
    it("rejects an oversized Content-Length header", async () => {
      const request = createRequest("{}", {
        "Content-Length": "2048",
      })

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "PAYLOAD_TOO_LARGE",
        statusCode: 413,
      })
    })

    it("rejects an oversized header before reading the body", async () => {
      const request = createRequest("{}", {
        "Content-Length": "2048",
      })

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "PAYLOAD_TOO_LARGE",
      })

      expect(request.bodyUsed).toBe(false)
    })

    it("rejects an oversized body without Content-Length", async () => {
      const request = createRequest(
        JSON.stringify({ text: "a".repeat(2000) })
      )

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "PAYLOAD_TOO_LARGE",
        statusCode: 413,
      })
    })

    it("rejects a body one byte over the limit", async () => {
      const request = createRequest("{}")

      await expect(
        parseJsonBody(request, 1)
      ).rejects.toMatchObject({
        code: "PAYLOAD_TOO_LARGE",
      })
    })

    it("does not trust an understated Content-Length", async () => {
      const request = createRequest(
        JSON.stringify({ text: "a".repeat(2000) }),
        {
          "Content-Length": "10",
        }
      )

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "PAYLOAD_TOO_LARGE",
      })
    })

    it("enforces the cumulative size across chunks", async () => {
      const request = createStreamRequest([
        encoder.encode('{"text":"'),
        encoder.encode("a".repeat(600)),
        encoder.encode("b".repeat(600)),
        encoder.encode('"}'),
      ])

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "PAYLOAD_TOO_LARGE",
      })
    })

    it("cancels the stream when the limit is exceeded", async () => {
      const cancel = vi.fn()

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            encoder.encode("a".repeat(2048))
          )
        },
        cancel,
      })

      const options: RequestInit & { duplex: "half" } = {
        method: "POST",
        body: stream,
        duplex: "half",
      }

      const request = new Request(
        "http://localhost/api/test",
        options
      )

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "PAYLOAD_TOO_LARGE",
      })

      expect(cancel).toHaveBeenCalledTimes(1)
    })
  })

  describe("invalid Content-Length headers", () => {
    it.each([
      "-1",
      "abc",
      "1.5",
      "1e3",
      "",
      "10, 20",
    ])("rejects Content-Length %j", async (value) => {
      const request = createRequest("{}", {
        "Content-Length": value,
      })

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        statusCode: 400,
      })
    })
  })

  describe("invalid request bodies", () => {
    it("rejects malformed JSON", async () => {
      const request = createRequest('{"name":}')

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        statusCode: 400,
      })
    })

    it("rejects an empty body", async () => {
      const request = createRequest("")

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      })
    })

    it("rejects a missing body", async () => {
      const request = new Request(
        "http://localhost/api/test",
        {
          method: "POST",
        }
      )

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      })
    })

    it("rejects a whitespace-only body", async () => {
      const request = createRequest("   ")

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      })
    })

    it("handles a stream reading failure", async () => {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.error(
            new Error("Connection interrupted")
          )
        },
      })

      const options: RequestInit & { duplex: "half" } = {
        method: "POST",
        body: stream,
        duplex: "half",
      }

      const request = new Request(
        "http://localhost/api/test",
        options
      )

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Unable to read request body",
      })
    })
  })

  describe("UTF-8 handling", () => {
    it("correctly parses multibyte characters", async () => {
      const request = createRequest(
        JSON.stringify({ text: "Hello 🌍 café" })
      )

      expect(await parseJsonBody(request, 1024)).toEqual({
        text: "Hello 🌍 café",
      })
    })

    it("measures bytes rather than string length", async () => {
      const body = JSON.stringify({
        text: "🌍".repeat(10),
      })

      const request = createRequest(body)

      await expect(
        parseJsonBody(request, body.length)
      ).rejects.toMatchObject({
        code: "PAYLOAD_TOO_LARGE",
      })
    })

    it("handles multibyte characters split across chunks", async () => {
      const emoji = encoder.encode("🌍")

      const request = createStreamRequest([
        encoder.encode('{"text":"'),
        emoji.slice(0, 2),
        emoji.slice(2),
        encoder.encode('"}'),
      ])

      expect(await parseJsonBody(request, 1024)).toEqual({
        text: "🌍",
      })
    })

    it("rejects invalid UTF-8", async () => {
      const request = createStreamRequest([
        encoder.encode('{"text":"'),
        new Uint8Array([0xff, 0xfe]),
        encoder.encode('"}'),
      ])

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      })
    })

    it("rejects an incomplete multibyte sequence", async () => {
      const request = createStreamRequest([
        encoder.encode('{"text":"'),
        new Uint8Array([0xf0, 0x9f]),
      ])

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
      })
    })
  })

  describe("invalid parser configuration", () => {
    it.each([
      0,
      -1,
      1.5,
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1,
    ])("rejects an invalid size limit of %s", async (limit) => {
      const request = createRequest("{}")

      await expect(
        parseJsonBody(request, limit)
      ).rejects.toThrow(
        "Invalid request body size limit"
      )
    })
  })

  describe("sensitive information protection", () => {
    it("does not expose malformed request contents", async () => {
      const request = createRequest(
        '{"password":"sensitive-value"'
      )

      await expect(
        parseJsonBody(request, 1024)
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: "Invalid JSON request body",
      })
    })
  })
})
