import { HttpApiMiddleware } from "effect/http-api"
import { UnauthorizedError } from "../errors.js"

export class Authorization extends HttpApiMiddleware.Service<Authorization>()("@mdevs/mai-HttpApiAuthorization", {
  error: UnauthorizedError,
}) {}
