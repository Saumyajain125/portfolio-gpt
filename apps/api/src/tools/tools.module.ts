import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RetrievalModule } from '../retrieval/retrieval.module';
import { Holding, Scheme, Transaction } from '../database/entities';
import { CalculateXirrTool } from './handlers/calculate-xirr.tool';
import { GetFinancialProfileTool } from './handlers/get-financial-profile.tool';
import { PlanGoalsTool } from './handlers/plan-goals.tool';
import { SaveFinancialProfileTool } from './handlers/save-financial-profile.tool';
import { CompareFundsTool } from './handlers/compare-funds.tool';
import { GetAssetAllocationTool } from './handlers/get-asset-allocation.tool';
import { GetHoldingsTool } from './handlers/get-holdings.tool';
import { GetTransactionsTool } from './handlers/get-transactions.tool';
import { ProjectScenarioTool } from './handlers/project-scenario.tool';
import { QueryPortfolioTool } from './handlers/query-portfolio.tool';
import { SearchDocumentsTool } from './handlers/search-documents.tool';
import { ToolRegistry } from './tool-registry.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Holding, Transaction, Scheme]),
    RetrievalModule,
  ],
  providers: [
    GetHoldingsTool,
    GetTransactionsTool,
    CalculateXirrTool,
    GetAssetAllocationTool,
    CompareFundsTool,
    SearchDocumentsTool,
    QueryPortfolioTool,
    ProjectScenarioTool,
    GetFinancialProfileTool,
    SaveFinancialProfileTool,
    PlanGoalsTool,
    ToolRegistry,
  ],
  exports: [ToolRegistry],
})
export class ToolsModule {}
