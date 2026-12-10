import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ROLES_KEY } from '@app/auth/decorators/roles.decorator';
import { JwtAuthGuard } from '@app/auth/guards/jwt.guard';
import { RolesGuard } from '@app/auth/guards/roles.guard';
import { SafeUser } from '@app/users/types/safe-user.type';
import { LeadFollowUpController } from './lead-follow-up.controller';
import { LeadFollowUpService } from './lead-follow-up.service';
import {
  QueryLeadFollowUpDto,
  SendFollowUpDto,
} from './schemas/lead-follow-up.schema';

describe('LeadFollowUpController', () => {
  let service: { list: jest.Mock; send: jest.Mock };
  let controller: LeadFollowUpController;
  const user = { id: 'u1', name: 'Admin' } as SafeUser;

  beforeEach(() => {
    service = { list: jest.fn(), send: jest.fn() };
    controller = new LeadFollowUpController(
      service as unknown as LeadFollowUpService,
    );
  });

  it('delegates the list and the send with the signed-in user', () => {
    void controller.list({ page: 1 } as never, user);
    void controller.send({ chatId: 'c1' }, { text: 'hi' }, user);

    expect(service.list).toHaveBeenCalledWith({ page: 1 }, user);
    expect(service.send).toHaveBeenCalledWith('c1', 'hi', user);
  });

  it('needs a signed-in ADMIN or CLIENT user', () => {
    expect(
      Reflect.getMetadata(GUARDS_METADATA, LeadFollowUpController),
    ).toEqual([JwtAuthGuard, RolesGuard]);
    expect(Reflect.getMetadata(ROLES_KEY, LeadFollowUpController)).toEqual([
      'ADMIN',
      'CLIENT',
    ]);
  });

  it('validates the query and the body with their Zod DTOs', () => {
    const types = (method: string) =>
      Reflect.getMetadata(
        'design:paramtypes',
        LeadFollowUpController.prototype,
        method,
      ) as unknown[];
    expect(types('list')[0]).toBe(QueryLeadFollowUpDto);
    expect(types('send')[1]).toBe(SendFollowUpDto);
  });
});
