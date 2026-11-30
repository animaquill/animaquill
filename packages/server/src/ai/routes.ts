import type { FastifyInstance, FastifyReply } from "fastify";
import type { Accounts } from "../auth/accounts.ts";
import type { SessionCredentials } from "../auth/credentials.ts";
import { fromThisSite } from "../auth/guard.ts";
import { Limits } from "../auth/limits.ts";
import { signedInWith } from "../auth/signed-in.ts";
import { describeError } from "../database.ts";
import { PROJECT_ID } from "../sync/hub.ts";
import { isTaskKind, isTaskTool, type Workrooms } from "./workrooms.ts";

/**
 * The tasks and workrooms of cloud AI of the person signed in (workrooms.ts). Only their own: every
 * query asks for their id. JSON; changes only from pages of this site; errors `{error}`:
 * signedOut (401), forbidden (403), notFound (404, also for a project they may not change),
 * invalid (400), busy (429), unavailable (503: no cloud AI on this server, as without an executor),
 * and 409 with the word of a refusal (`StartRefusal`: tool, tooLarge, tooMany, limit, disabled, or
 * what the deployment's policy says).
 *
 * - `POST /api/ai/tasks` `{project, tool, kind}`: starts a task. 201 `{task, workroom}`, each as
 *   it is now: the task `queued` (its workroom opens, is full, or waits for another of theirs, which
 *   its `reason` names), or `starting`.
 * - `GET /api/ai/tasks?project=`: `{tasks}`, those that have not ended and those that ended within
 *   a day, of one project or all.
 * - `DELETE /api/ai/tasks/:id`: stops it. 204.
 * - `GET /api/ai/workrooms`: `{workrooms}`, as the tasks, each with its time (`WorkroomTime`).
 * - `DELETE /api/ai/workrooms/:id`: closes it, with its tasks. 204.
 */

export interface AiRoutesOptions {
  readonly origin: string;
  readonly accounts: () => Accounts | undefined;
  readonly credentials: SessionCredentials;
  /** Undefined where this server has no cloud AI, or not yet. */
  readonly workrooms: () => Workrooms | undefined;
  readonly now?: (() => number) | undefined;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const aiRoutes = async (app: FastifyInstance, options: AiRoutesOptions) => {
  const guard = fromThisSite(options.origin);
  const signedIn = signedInWith(options.credentials, options.accounts, () => true);
  const limits = new Limits(
    { perClient: 600, perOwn: 300, ceiling: 30_000 },
    10 * 60_000,
    options.now ?? Date.now,
  );

  app.setErrorHandler((error, request, reply) => {
    const status =
      typeof (error as { statusCode?: unknown }).statusCode === "number"
        ? (error as { statusCode: number }).statusCode
        : 500;
    if (status >= 500) {
      request.log.error({ err: describeError(error) }, "failed");
      return reply.code(503).send({ error: "unavailable" });
    }
    return reply.code(status).send({ error: "invalid" });
  });

  /** The person and the workrooms, or undefined where that was answered already. */
  const who = async (request: Parameters<typeof signedIn>[0], reply: FastifyReply) => {
    const user = await signedIn(request, reply, limits);
    if (!user) return undefined;
    const workrooms = options.workrooms();
    if (!workrooms) {
      await reply.code(503).send({ error: "unavailable" });
      return undefined;
    }
    return { userId: user.userId, workrooms };
  };

  app.post<{ Body: unknown }>(
    "/api/ai/tasks",
    {
      config: {
        access: {
          inside: "edit",
          why: "the project comes in the body; starting a task asks the policy in its transaction",
        },
      },
      preHandler: guard,
      bodyLimit: 4096,
    },
    async (request, reply) => {
      const asked = await who(request, reply);
      if (!asked) return reply;
      const body = request.body;
      if (
        !isRecord(body) ||
        typeof body.project !== "string" ||
        !PROJECT_ID.test(body.project) ||
        !isTaskTool(body.tool) ||
        !isTaskKind(body.kind)
      )
        return reply.code(400).send({ error: "invalid" });
      const done = await asked.workrooms.startTask(asked.userId, {
        projectId: body.project,
        tool: body.tool,
        kind: body.kind,
      });
      if ("refused" in done)
        return done.refused === "notFound"
          ? reply.code(404).send({ error: "notFound" })
          : reply.code(409).send({ error: done.refused });
      return reply.code(201).send(done);
    },
  );

  app.get<{ Querystring: { project?: string } }>(
    "/api/ai/tasks",
    { config: { access: { none: "only the person's own tasks, which they started" } } },
    async (request, reply) => {
      const asked = await who(request, reply);
      if (!asked) return reply;
      const { project } = request.query;
      if (project !== undefined && !PROJECT_ID.test(project))
        return reply.code(400).send({ error: "invalid" });
      return { tasks: await asked.workrooms.tasksOf(asked.userId, project) };
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/ai/tasks/:id",
    { config: { access: { none: "only the person's own task" } }, preHandler: guard },
    async (request, reply) => {
      const asked = await who(request, reply);
      if (!asked) return reply;
      if (!ID.test(request.params.id)) return reply.code(404).send({ error: "notFound" });
      const done = await asked.workrooms.stopTask(asked.userId, request.params.id);
      return done ? reply.code(204).send() : reply.code(404).send({ error: "notFound" });
    },
  );

  app.get(
    "/api/ai/workrooms",
    { config: { access: { none: "only the person's own workrooms" } } },
    async (request, reply) => {
      const asked = await who(request, reply);
      if (!asked) return reply;
      return { workrooms: await asked.workrooms.workroomsOf(asked.userId) };
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/ai/workrooms/:id",
    { config: { access: { none: "only the person's own workroom" } }, preHandler: guard },
    async (request, reply) => {
      const asked = await who(request, reply);
      if (!asked) return reply;
      if (!ID.test(request.params.id)) return reply.code(404).send({ error: "notFound" });
      const done = await asked.workrooms.closeWorkroom(asked.userId, request.params.id);
      return done ? reply.code(204).send() : reply.code(404).send({ error: "notFound" });
    },
  );
};
