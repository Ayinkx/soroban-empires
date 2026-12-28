import { Router, Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { fetchLeaderboard, fetchAllianceLeaderboard } from '../../db/queries';
import { parseLimit } from '../validators';

export function createLeaderboardRouter(db: Pool): Router {
  const router = Router();

  router.get('/', handleLeaderboard(db));
  router.get('/alliances', handleAllianceLeaderboard(db));

  return router;
}

/** Returns the top players ordered by systems owned */
function handleLeaderboard(db: Pool) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const limit = parseLimit(req.query);
      const players = await fetchLeaderboard(db, limit);
      res.json({ players, limit });
    } catch (err) {
      next(err);
    }
  };
}

/** Returns alliances ranked by combined systems owned */
function handleAllianceLeaderboard(db: Pool) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const limit = parseLimit(req.query);
      const alliances = await fetchAllianceLeaderboard(db, limit);
      res.json({ alliances, limit });
    } catch (err) {
      next(err);
    }
  };
}
