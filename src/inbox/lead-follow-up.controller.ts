// inbox/lead-follow-up.controller.ts
import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse } from '@nestjs/swagger';
import { CurrentUser } from '@app/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '@app/auth/guards/jwt.guard';
import { RolesGuard } from '@app/auth/guards/roles.guard';
import { Roles } from '@app/auth/decorators/roles.decorator';
import { SafeUser } from '@app/users/types/safe-user.type';
import { ChatIdParamDto } from '@app/conversations/schemas/chat.schema';
import { ExchangeRecordDto } from '@app/conversations/schemas/message-reply.schema';
import {
  LeadFollowUpPageDto,
  QueryLeadFollowUpDto,
  SendFollowUpDto,
} from './schemas/lead-follow-up.schema';
import { LeadFollowUpService } from './lead-follow-up.service';

// Not under /chats: a word there would be read as GET /chats/:chatId.
@Controller('lead-follow-ups')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'CLIENT')
export class LeadFollowUpController {
  constructor(private readonly followUps: LeadFollowUpService) {}

  @Get()
  @ApiOkResponse({ type: LeadFollowUpPageDto })
  list(@Query() query: QueryLeadFollowUpDto, @CurrentUser() user: SafeUser) {
    return this.followUps.list(query, user);
  }

  /** One chat per request: the agent confirms each follow-up (Meta's HUMAN_AGENT rule). */
  @Post(':chatId')
  @ApiCreatedResponse({ type: ExchangeRecordDto })
  send(
    @Param() { chatId }: ChatIdParamDto,
    @Body() dto: SendFollowUpDto,
    @CurrentUser() user: SafeUser,
  ) {
    return this.followUps.send(chatId, dto.text, user);
  }
}
