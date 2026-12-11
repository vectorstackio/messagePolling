import { describe, expect, it } from "vitest"
import mongoose from "mongoose"

import {
  isDatabaseUnavailableError,
} from "@/lib/errors/isDatabaseUnavailableError"

import { AppError } from "@/lib/errors/appError"

describe("isDatabaseUnavailableError", () => {
  describe("database availability errors", () => {
    it.each([
      new mongoose.Error.MongooseServerSelectionError(
        "Server unavailable"
      ),
      Object.create(
        mongoose.mongo.MongoServerSelectionError.prototype
      ) as Error,
      new mongoose.mongo.MongoNetworkError(
        "Network failure"
      ),
      new mongoose.mongo.MongoNetworkTimeoutError(
        "Network timeout"
      ),
      new mongoose.mongo.MongoTopologyClosedError(
        "Topology closed"
      ),
      new mongoose.mongo.MongoNotConnectedError(
        "Not connected"
      ),
      new mongoose.mongo.MongoServerClosedError(
        "Server closed"
      ),
    ])("recognises $name", error => {
      expect(
        isDatabaseUnavailableError(error)
      ).toBe(true)
    })

    it("recognises a connection pool timeout", () => {
      const error = new Error("Connection pool timeout")

      error.name = "MongoWaitQueueTimeoutError"

      expect(
        isDatabaseUnavailableError(error)
      ).toBe(true)
    })
  })

  describe("other database errors", () => {
    it("does not classify duplicate key errors as unavailable", () => {
      const error = new mongoose.mongo.MongoServerError({
        message: "Duplicate key",
        code: 11000,
      })

      expect(
        isDatabaseUnavailableError(error)
      ).toBe(false)
    })

    it("does not classify invalid database queries as unavailable", () => {
      const error = new mongoose.mongo.MongoServerError({
        message: "Invalid query",
        code: 2,
      })

      expect(
        isDatabaseUnavailableError(error)
      ).toBe(false)
    })

    it("does not classify validation errors as unavailable", () => {
      const error = new mongoose.Error.ValidationError()

      expect(
        isDatabaseUnavailableError(error)
      ).toBe(false)
    })
  })

  describe("application errors", () => {
    it.each([
      new Error("Unexpected error"),
      new TypeError("Invalid operation"),
      new RangeError("Invalid range"),
      new AppError("SERVICE_UNAVAILABLE", "Unavailable"),
      new AppError("FORBIDDEN", "Access denied"),
      new Error("MongoDB connection failed"),
    ])("does not classify $name as a database failure", error => {
      expect(
        isDatabaseUnavailableError(error)
      ).toBe(false)
    })
  })

  describe("non-error values", () => {
    it.each([
      undefined,
      null,
      false,
      123,
      "MongoNetworkError",
      {},
      { name: "MongoNetworkError" },
      { name: "MongoWaitQueueTimeoutError" },
    ])("rejects non-error value %j", value => {
      expect(
        isDatabaseUnavailableError(value)
      ).toBe(false)
    })
  })
})
