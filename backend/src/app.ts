import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyServerOptions,
} from 'fastify';
import { ZodError } from 'zod';
import { loadConfig, type AppConfig } from './config';
import { JsonMissionsRepository } from './repositories/missions.repository';
import { registerRoutes } from './routes';
import { AsteroidsService } from './services/asteroids.service';
import { DebrisService } from './services/debris.service';
import { LaunchesService } from './services/launches.service';
import { MissionsService } from './services/missions.service';
import { SolarSystemService } from './services/solar-system.service';
import { SpaceEventsService } from './services/space-events.service';
import { TelescopesService } from './services/telescopes.service';
import type { ApiErrorResponse } from './schemas/api.types';
import { AppError } from './utils/errors';

export interface BuildAppOptions {
  config?: AppConfig;
  logger?: FastifyServerOptions['logger'];
  missionsService?: MissionsService;
  launchesService?: LaunchesService;
  asteroidsService?: AsteroidsService;
  spaceEventsService?: SpaceEventsService;
  solarSystemService?: SolarSystemService;
  telescopesService?: TelescopesService;
  debrisService?: DebrisService;
}

function formatErrorBody(
  code: string,
  message: string,
  details?: unknown
): ApiErrorResponse {
  return {
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  };
}

/**
 * Constructs and configures a Fastify application instance without binding a port.
 * Loads prepared datasets into memory on startup.
 */
export async function buildApp(
  options: BuildAppOptions = {}
): Promise<FastifyInstance> {
  const config = options.config ?? loadConfig();

  const app = Fastify({
    logger:
      options.logger !== undefined
        ? options.logger
        : {
            level: config.logLevel,
          },
  });

  const missionsService =
    options.missionsService ??
    new MissionsService(
      new JsonMissionsRepository({
        rawDir: config.paths.rawDir,
        processedDir: config.paths.processedDir,
        overridesDir: config.paths.overridesDir,
      })
    );

  const launchesService =
    options.launchesService ?? new LaunchesService(config.paths.processedDir);

  const asteroidsService =
    options.asteroidsService ?? new AsteroidsService(config.paths.processedDir);

  const spaceEventsService =
    options.spaceEventsService ??
    new SpaceEventsService(config.paths.processedDir);

  const solarSystemService =
    options.solarSystemService ??
    new SolarSystemService({
      processedDir: config.paths.processedDir,
      overridesDir: config.paths.overridesDir,
    });

  const telescopesService =
    options.telescopesService ??
    new TelescopesService({
      processedDir: config.paths.processedDir,
      overridesDir: config.paths.overridesDir,
    });

  const debrisService =
    options.debrisService ?? new DebrisService(config.paths.processedDir);

  const [loaded, launchesLoaded, asteroidsLoaded, , , , debrisLoaded] =
    await Promise.all([
      missionsService.initialize(),
      launchesService.initialize(),
      asteroidsService.initialize(),
      spaceEventsService.initialize(),
      solarSystemService.initialize(),
      telescopesService.initialize(),
      debrisService.initialize(),
    ]);

  if (!loaded) {
    app.log.warn(
      { processedDir: config.paths.processedDir },
      'Processed ISRO missions dataset not found at startup; /api/missions will return 503 until ingested'
    );
  }
  if (!launchesLoaded) {
    app.log.warn(
      { processedDir: config.paths.processedDir },
      'Processed ISRO launches dataset not found at startup; /api/launches will return 503 until ingested'
    );
  }
  if (!asteroidsLoaded) {
    app.log.warn(
      { processedDir: config.paths.processedDir },
      'Processed asteroids report not found at startup; /api/asteroids will return 503 until ingested'
    );
  }
  if (!debrisLoaded) {
    app.log.warn(
      { processedDir: config.paths.processedDir },
      'Processed debris stats dataset not found at startup; /api/debris/stats will return 503 until ingested'
    );
  }

  app.setNotFoundHandler((request, reply) => {
    return reply
      .status(404)
      .send(
        formatErrorBody(
          'ROUTE_NOT_FOUND',
          `Route ${request.method} ${request.url} not found`
        )
      );
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply
        .status(error.statusCode)
        .send(formatErrorBody(error.code, error.message, error.details));
    }

    if (error instanceof ZodError) {
      return reply
        .status(400)
        .send(
          formatErrorBody('VALIDATION_ERROR', 'Invalid request parameters', error.flatten())
        );
    }

    const fastifyError = error as FastifyError;
    if (fastifyError.validation) {
      return reply
        .status(400)
        .send(
          formatErrorBody(
            'VALIDATION_ERROR',
            fastifyError.message,
            fastifyError.validation
          )
        );
    }

    const statusCode =
      typeof fastifyError.statusCode === 'number' && fastifyError.statusCode >= 400
        ? fastifyError.statusCode
        : 500;

    if (statusCode >= 500) {
      request.log.error({ err: error }, 'Unhandled server error');
      const message =
        config.nodeEnv === 'production'
          ? 'Internal server error'
          : fastifyError.message || 'Internal server error';
      return reply
        .status(500)
        .send(formatErrorBody('INTERNAL_SERVER_ERROR', message));
    }

    return reply
      .status(statusCode)
      .send(
        formatErrorBody(
          fastifyError.code || 'REQUEST_ERROR',
          fastifyError.message
        )
      );
  });

  await registerRoutes(app, {
    missionsService,
    launchesService,
    asteroidsService,
    spaceEventsService,
    solarSystemService,
    telescopesService,
    debrisService,
  });

  return app;
}
