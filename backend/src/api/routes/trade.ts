import { Router, Request, Response, NextFunction } from 'express';
import { Pool } from 'pg';
import { fetchOpenTradeOffers, fetchOpenTradeOffersByMaker } from '../../db/queries';
import { parsePagination, parseStellarAddress } from '../validators';

/**
 * Read-only view of the offers the indexer has seen on-chain.
 *
 * Creating, accepting and cancelling an offer moves escrowed assets, so those
 * happen only in the resources contract, authorized by the player's wallet.
 */
export function createTradeRouter(db: Pool): Router {
  const router = Router();
  router.get('/', listOffers(db));
  return router;
}

/**
 * GET /trades — open offers that have not expired, newest first.
 * With `?maker=G...`, that player's open offers instead, expired ones included.
 */
function listOffers(db: Pool) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { limit, offset } = parsePagination(req.query);
      const trades =
        req.query.maker === undefined
          ? await fetchOpenTradeOffers(db, limit, offset)
          : await fetchOpenTradeOffersByMaker(
              db,
              parseStellarAddress(String(req.query.maker)),
              limit,
              offset,
            );
      res.json({ trades, limit, offset });
    } catch (err) {
      next(err);
    }
  };
}
