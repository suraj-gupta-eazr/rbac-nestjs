import {
  Controller,
  Post,
  Get,
  Body,
  Req,
  Res,
  UseGuards,
  HttpCode,
} from '@nestjs/common';
import { Request, Response } from 'express';
import * as jwt from 'jsonwebtoken';
import { AuthService } from './auth.service';
import { UsersRepository } from '../users/users.repository';
import { LoginDto } from './dto/login.dto';
import { RefreshDto } from './dto/refresh.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { AuthGuard } from '../common/guards/auth.guard';
import { Public } from '../common/decorators/public.decorator';
import { ERROR_CODES } from '../common/constants/errors.constants';

@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private usersRepository: UsersRepository,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() loginDto: LoginDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const result = await this.authService.login(
      loginDto.email,
      loginDto.password,
      ip,
    );

    return res.status(200).json({
      statusCode: 200,
      data: result,
    });
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Body() refreshDto: RefreshDto, @Res() res: Response) {
    const result = await this.authService.refresh(refreshDto.refreshToken);
    return res.status(200).json({
      statusCode: 200,
      data: result,
    });
  }

  @UseGuards(AuthGuard)
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res() res: Response) {
    const token = req.headers.authorization!.split(' ')[1];
    const refreshToken = req.body?.refreshToken || '';

    // Decode to get exp claim for blacklist TTL
    const decoded = jwt.decode(token) as { exp: number };

    await this.authService.logout(token, refreshToken, decoded.exp);

    return res.status(200).json({
      statusCode: 200,
      message: 'Logged out successfully',
    });
  }

  @UseGuards(AuthGuard)
  @Get('me')
  async me(@Req() req: Request, @Res() res: Response) {
    const user = await this.usersRepository.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        statusCode: 404,
        error: ERROR_CODES.NOT_FOUND,
        message: 'User not found',
        timestamp: new Date().toISOString(),
        path: req.originalUrl,
      });
    }

    return res.status(200).json({
      statusCode: 200,
      data: {
        id: user.id,
        email: user.email,
        role: user.role,
        orgId: user.org_id,
        departmentId: user.department_id,
        isActive: user.is_active,
        createdAt: user.created_at,
      },
    });
  }

  @UseGuards(AuthGuard)
  @Post('password/change')
  @HttpCode(200)
  async changePassword(
    @Body() changePasswordDto: ChangePasswordDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.authService.changePassword(
      req.user.id,
      changePasswordDto.currentPassword,
      changePasswordDto.newPassword,
    );

    return res.status(200).json({
      statusCode: 200,
      message: 'Password changed successfully. Please log in again.',
    });
  }
}
