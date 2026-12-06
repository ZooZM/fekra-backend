import { IBaseRepository } from '@common/repositories/base.repository.interface';
import { CreateClientData } from '../interfaces/create-client-data.interface';
import { UpdateClientData } from '../interfaces/update-client-data.interface';
import {
  AccountField,
  ChatRoute,
  ClientActor,
  ClientAdminRecord,
  ClientRecord,
  ClientRef,
  ClientUpdateResult,
  ClientWorkflowData,
  ReplyRunAction,
} from '../types/client.types';
import { ReplyRunActivityDetails } from '@common/zod/json-columns.schema';
import { QueryClientInput } from '../schemas/query-client.schema';

export const CLIENTS_REPOSITORY = 'CLIENTS_REPOSITORY';

// create/update/delete take the acting admin and write the activity entry in the same
// transaction, so a change and its record can't separate.
export interface IClientsRepository extends Omit<
  IBaseRepository<
    ClientAdminRecord,
    CreateClientData,
    UpdateClientData,
    QueryClientInput
  >,
  'create' | 'update' | 'delete'
> {
  create(
    data: CreateClientData,
    actor: ClientActor,
  ): Promise<ClientAdminRecord>;
  /** null: no such client. */
  update(
    id: string,
    data: UpdateClientData,
    expectedVersion: number,
    actor: ClientActor,
  ): Promise<ClientUpdateResult | null>;
  /** false: no such client. */
  delete(id: string, actor: ClientActor): Promise<boolean>;

  /** Finds a client by its Facebook page or Instagram account id. */
  findByAccountId(accountId: string): Promise<ClientRecord | null>;

  /** The first account id already used by another client, if any. */
  findMetaAccountConflict(
    ids: { fbPageId?: string | null; instaAccountId?: string | null },
    excludeId?: string,
  ): Promise<AccountField | null>;
  getClientDataForWorkFlow(brandId: string): Promise<ClientWorkflowData | null>;

  /**
   * The chat route by account id. Reads the database first and refreshes the cache; falls back to
   * the cached copy only when the database fails (research R16). null: unknown account.
   */
  findChatRoute(accountId: string): Promise<ChatRoute | null>;
  /** The chat route by client id. Never cached; throws when the database fails. */
  findChatRouteById(clientId: string): Promise<ChatRoute | null>;
  /**
   * Drops the client's cached copies (by its Meta account ids), so the next webhook reads the
   * saved state. Never throws: on a failure the copies expire on their own.
   */
  forgetCachedClient(clientId: string): Promise<void>;
  /** Like getClientDataForWorkFlow, but database first (cache only as an outage fallback). */
  findWorkflowDataFresh(accountId: string): Promise<ClientWorkflowData | null>;
  /** The encrypted Page token. null: no such client, or it has no Page token. */
  getAccessToken(clientId: string): Promise<string | null>;
  /** The encrypted Instagram Login token. null: no such client, or it has none. */
  getInstaAccessToken(clientId: string): Promise<string | null>;
  /**
   * Records a reply run starting or stopping. No client row changes, so this is one insert and
   * the client does not have to exist anymore: the entry keeps its name.
   */
  recordReplyRunActivity(
    client: ClientRef,
    action: ReplyRunAction,
    actor: ClientActor,
    details: ReplyRunActivityDetails,
  ): Promise<void>;
  /** false: no such client. Does not change the version. */
  setAccessToken(
    clientId: string,
    encryptedToken: string,
    actor: ClientActor,
  ): Promise<boolean>;
  /** Same as setAccessToken, for the Instagram Login token. */
  setInstaAccessToken(
    clientId: string,
    encryptedToken: string,
    actor: ClientActor,
  ): Promise<boolean>;
}
