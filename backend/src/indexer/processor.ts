import { Pool } from 'pg';
import {
  upsertStarSystem,
  saveBattle,
  incrementPlayerSystemsOwned,
  decrementPlayerSystemsOwned,
  saveResourceEvent,
  upsertFleetSnapshot,
  applyFleetLosses,
  createAlliance,
  addAllianceMember,
  removeAllianceMember,
  saveTradeOffer,
  closeTradeOffer,
  ClosedTradeStatus,
  clearFleetSnapshot,
  createNotification,
  saveGalaxyEvent,
  setStarSystemUpgradeLevel,
} from '../db/queries';

export interface ContractEvent {
  contractId: string;
  topic: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- decoded XDR can be any native value
  value: any;
  ledgerSequence: number;
}

/**
 * Optional callback invoked after a relevant event is successfully persisted.
 * Used by the WebSocket server (#220) to broadcast push updates to connected clients.
 */
export type EventBroadcaster = (event: ContractEvent) => void;

/** Routes a contract event to the correct handler based on its topic */
export async function processEvent(
  db: Pool,
  event: ContractEvent,
  broadcast?: EventBroadcaster,
): Promise<void> {
  const topic = event.topic[0];

  switch (topic) {
    case 'claimed':
      await processSystemClaimed(db, event);
      break;
    case 'transfer':
      await processOwnershipTransferred(db, event);
      break;
    case 'battle_resolved':
      await processBattleResolved(db, event);
      break;
    case 'minted':
      await processResourceMinted(db, event);
      break;
    case 'burned':
      await processResourceBurned(db, event);
      break;
    case 'mined':
      await processResourceMined(db, event);
      break;
    case 'built':
      await processUnitsBuilt(db, event);
      break;
    case 'losses':
      await processFleetLosses(db, event);
      break;
    case 'fleet_reset':
      await processFleetReset(db, event);
      break;
    case 'system_abandoned':
      await processSystemAbandoned(db, event);
      break;
    case 'alliance_created':
      await processAllianceCreated(db, event);
      break;
    case 'alliance_joined':
      await processAllianceJoined(db, event);
      break;
    case 'alliance_left':
      await processAllianceLeft(db, event);
      break;
    case 'trade_offered':
      await processTradeOffered(db, event);
      break;
    case 'trade_accepted':
      await processTradeOfferClosed(db, event, 'accepted');
      break;
    case 'trade_cancelled':
      await processTradeOfferClosed(db, event, 'cancelled');
      break;
    case 'pirate_raid':
    case 'resource_surge':
      await processGalaxyEvent(db, event);
      break;
    case 'upgraded':
      await processSystemUpgraded(db, event);
      break;
    default:
      // Unknown event — skip silently
      return;
  }

  // Broadcast to WebSocket clients after successful persistence (#220).
  broadcast?.(event);
}

/** Handles trade_offered — topic: ["trade_offered", maker], value: TradeOffer struct */
async function processTradeOffered(db: Pool, event: ContractEvent): Promise<void> {
  const offer = event.value;

  await saveTradeOffer(
    db,
    {
      offer_id: String(offer.offer_id),
      maker: offer.maker,
      offer_resource: unwrapEnum(offer.offer_resource),
      offer_amount: String(offer.offer_amount),
      want_resource: unwrapEnum(offer.want_resource),
      want_amount: String(offer.want_amount),
      created_at: Number(offer.created_at),
      expires_at: Number(offer.expires_at),
    },
    event.ledgerSequence,
  );
}

/**
 * Handles trade_accepted — topic: ["trade_accepted", taker], value: [offer_id, maker]
 * and trade_cancelled — topic: ["trade_cancelled", maker], value: offer_id
 */
async function processTradeOfferClosed(
  db: Pool,
  event: ContractEvent,
  status: ClosedTradeStatus,
): Promise<void> {
  const offerId = Array.isArray(event.value) ? event.value[0] : event.value;
  await closeTradeOffer(db, String(offerId), status);
}

/** A Soroban enum variant without data decodes to a one-item array, such as ["Iron"]. */
export function unwrapEnum(value: string | string[]): string {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Handles upgraded event (#296). The galaxy-map contract publishes
 * `("upgraded", player)` with the value `(system_id, next_level, cost)`.
 * Only the stored level changes; ownership and owned-system counts do not.
 */
async function processSystemUpgraded(db: Pool, event: ContractEvent): Promise<void> {
  const [systemId, nextLevel] = event.value;
  await setStarSystemUpgradeLevel(db, Number(systemId), Number(nextLevel));
}

/** Handles system_claimed event — updates star_systems and player stats */
async function processSystemClaimed(db: Pool, event: ContractEvent): Promise<void> {
  const player = event.topic[1];
  const systemId = event.value;

  await upsertStarSystem(db, systemId, player, event.ledgerSequence);
  await incrementPlayerSystemsOwned(db, player);
}

/** Handles system_abandoned event: clears the owner and decrements the abandoning player's count */
async function processSystemAbandoned(db: Pool, event: ContractEvent): Promise<void> {
  const player = event.topic[1];
  const systemId = Number(event.value);

  await upsertStarSystem(db, systemId, null, event.ledgerSequence);
  await decrementPlayerSystemsOwned(db, player);
}

/** Handles ownership_transferred event — updates both old and new owner stats */
async function processOwnershipTransferred(db: Pool, event: ContractEvent): Promise<void> {
  const systemId = Number(event.topic[1]);
  const [oldOwner, newOwner] = event.value;

  await upsertStarSystem(db, systemId, newOwner, event.ledgerSequence);

  if (oldOwner) {
    await decrementPlayerSystemsOwned(db, oldOwner);
  }

  await incrementPlayerSystemsOwned(db, newOwner);
}

/** Handles battle_resolved event — saves battle record and updates player win/loss counts */
async function processBattleResolved(db: Pool, event: ContractEvent): Promise<void> {
  // Field names match the Rust BattleResult struct's actual encoding
  // (snake_case), not a JS naming convention.
  const { battle_id, attacker, defender, system_id, winner, rounds } = event.value;

  await saveBattle(
    db,
    battle_id,
    attacker,
    defender,
    system_id,
    winner,
    rounds,
    event.ledgerSequence,
  );

  // Notify the loser (#217)
  const loser = winner === attacker ? defender : attacker;
  await createNotification(db, loser, 'battle_lost', `You lost a battle at system ${system_id}.`, {
    battle_id: String(battle_id),
    attacker,
    defender,
    system_id,
    winner,
    rounds,
  });
  await createNotification(db, winner, 'battle_won', `You won a battle at system ${system_id}.`, {
    battle_id: String(battle_id),
    attacker,
    defender,
    system_id,
    winner,
    rounds,
  });
}

async function saveResource(
  db: Pool,
  event: ContractEvent,
  player: string,
  resourceType: string | string[],
  action: 'mint' | 'burn' | 'mine',
  amount: bigint | number | string,
): Promise<void> {
  const resource = unwrapEnum(resourceType);
  await saveResourceEvent(db, player, resource, action, BigInt(amount), event.ledgerSequence);
}

/** Handles minted event — topic: ["minted", player], value: [ResourceType, amount] */
async function processResourceMinted(db: Pool, event: ContractEvent): Promise<void> {
  const player = event.topic[1];
  const [resourceType, amount] = event.value;

  await saveResource(db, event, player, resourceType, 'mint', amount);
}

/** Handles burned event — topic: ["burned", player], value: [ResourceType, amount] */
async function processResourceBurned(db: Pool, event: ContractEvent): Promise<void> {
  const player = event.topic[1];
  const [resourceType, amount] = event.value;

  await saveResource(db, event, player, resourceType, 'burn', amount);
}

/** Handles mined event — topic: ["mined", player], value: [system_id, ResourceType, amount] */
async function processResourceMined(db: Pool, event: ContractEvent): Promise<void> {
  const player = event.topic[1];
  const [, resourceType, amount] = event.value;

  await saveResource(db, event, player, resourceType, 'mine', amount);
}

/**
 * Handles built event — topic: ["built", player], value: [UnitType, count]
 * Upserts the player's fleet_snapshot, incrementing the built unit type's count.
 */
async function processUnitsBuilt(db: Pool, event: ContractEvent): Promise<void> {
  const player = event.topic[1];
  const [unitType, count] = event.value;

  await upsertFleetSnapshot(db, player, unwrapEnum(unitType), Number(count));
}

/**
 * Handles losses event — topic: ["losses", player], value: Fleet struct
 * Subtracts lost units from the stored snapshot, clamped at zero.
 */
async function processFleetLosses(db: Pool, event: ContractEvent): Promise<void> {
  const player = event.topic[1];
  const { scouts, fighters, cruisers, dreadnoughts } = event.value;

  await applyFleetLosses(
    db,
    player,
    Number(scouts),
    Number(fighters),
    Number(cruisers),
    Number(dreadnoughts),
  );
}

/** Handles fleet_reset — topic: ["fleet_reset", admin], value: the player whose fleet was reset */
async function processFleetReset(db: Pool, event: ContractEvent): Promise<void> {
  await clearFleetSnapshot(db, event.value);
}

/** The size of the `alliances.name` column, in characters. */
const ALLIANCE_NAME_MAX_LENGTH = 64;

/** Makes a name fit its column. Postgres text cannot hold a NUL character. */
function toStorableAllianceName(name: string): string {
  // Spreading counts characters the way Postgres does, and never cuts one in half.
  const characters = [...name].filter((character) => character !== '\0');
  return characters.slice(0, ALLIANCE_NAME_MAX_LENGTH).join('');
}

/**
 * Handles alliance_created — topic: ["alliance_created", leader],
 * value: [alliance_id, name]
 *
 * A name that does not fit is shortened. Skipping the alliance instead would
 * also lose everyone who joins it later.
 */
async function processAllianceCreated(db: Pool, event: ContractEvent): Promise<void> {
  const leader = event.topic[1];
  const [allianceId, name] = event.value;

  await createAlliance(
    db,
    Number(allianceId),
    toStorableAllianceName(String(name)),
    leader,
    event.ledgerSequence,
  );
}

/**
 * Handles alliance_joined — topic: ["alliance_joined", player],
 * value: alliance_id
 */
async function processAllianceJoined(db: Pool, event: ContractEvent): Promise<void> {
  const player = event.topic[1];
  const allianceId = Array.isArray(event.value) ? event.value[0] : event.value;

  await addAllianceMember(db, Number(allianceId), player, 'member');

  // Notify the player that they joined an alliance (#217)
  await createNotification(db, player, 'alliance_joined', `You joined alliance ${allianceId}.`, {
    alliance_id: Number(allianceId),
  });
}

/**
 * Handles alliance_left — topic: ["alliance_left", player], value: alliance_id
 * Removes the player from their alliance and refreshes the member count.
 */
async function processAllianceLeft(db: Pool, event: ContractEvent): Promise<void> {
  const player = event.topic[1];

  await removeAllianceMember(db, player);

  // Notify the player that they left an alliance (#217)
  await createNotification(db, player, 'alliance_left', 'You left your alliance.', null);
}

/**
 * Handles pirate_raid and resource_surge galaxy events (#206/#207).
 * topic: ["pirate_raid"|"resource_surge", system_id], value: { player?, magnitude }
 */
async function processGalaxyEvent(db: Pool, event: ContractEvent): Promise<void> {
  const eventType = event.topic[0];
  const systemId = Number(event.topic[1]);
  const magnitude = Number(event.value?.magnitude ?? event.value ?? 0);
  const affectedPlayer = event.value?.player ?? undefined;

  await saveGalaxyEvent(db, eventType, systemId, magnitude, event.ledgerSequence, affectedPlayer);
}
