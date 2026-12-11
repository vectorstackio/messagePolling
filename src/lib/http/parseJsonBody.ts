import { AppError } from "@/lib/errors/appError"

export async function parseJsonBody(
  request: Request,
  maxBytes: number
): Promise<unknown> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new Error("Invalid request body size limit")
  }

  const contentLength = request.headers.get("content-length")

  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) {
      throw new AppError(
        "BAD_REQUEST",
        "Invalid Content-Length header"
      )
    }

    if (Number(contentLength) > maxBytes) {
      throw payloadTooLarge()
    }
  }

  if (!request.body) {
    throw new AppError(
      "BAD_REQUEST",
      "Request body is required"
    )
  }

  const reader = request.body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })

  let totalBytes = 0
  let body = ""

  try {
    while (true) {
      const { done, value } = await reader.read()

      if (done) {
        break
      }

      totalBytes += value.byteLength

      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined)

        throw payloadTooLarge()
      }

      body += decoder.decode(value, { stream: true })
    }

    body += decoder.decode()
  } catch (error) {
    if (error instanceof AppError) {
      throw error
    }

    await reader.cancel().catch(() => undefined)

    throw new AppError(
      "BAD_REQUEST",
      "Unable to read request body"
    )
  } finally {
    reader.releaseLock()
  }

  try {
    return JSON.parse(body) as unknown
  } catch {
    throw new AppError(
      "BAD_REQUEST",
      "Invalid JSON request body"
    )
  }
}

function payloadTooLarge(): AppError {
  return new AppError(
    "PAYLOAD_TOO_LARGE",
    "Request body exceeds the permitted size"
  )
}
