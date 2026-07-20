import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Scheme } from '../database/entities';
import { CasParserService } from './cas-parser.service';
import { PdfTextExtractor } from './pdf-text.extractor';
import { SchemeNormaliser } from './scheme-normaliser';

@Module({
  imports: [TypeOrmModule.forFeature([Scheme])],
  providers: [CasParserService, PdfTextExtractor, SchemeNormaliser],
  exports: [CasParserService],
})
export class ParserModule {}
