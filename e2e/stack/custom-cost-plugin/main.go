package main

import (
	"time"

	"github.com/hashicorp/go-plugin"
	"github.com/opencost/opencost/core/pkg/model/pb"
	ocplugin "github.com/opencost/opencost/core/pkg/plugin"
	"google.golang.org/protobuf/types/known/timestamppb"
)

// SeedCustomCostSource is a disposable, credential-free OpenCost CustomCostSource
// plugin for E2E stack reconciliation (R08). It returns deterministic completed-UTC-day
// external cost records matching OpenCost's FOCUS-based pb.CustomCost schema.
type SeedCustomCostSource struct{}

func (s *SeedCustomCostSource) GetCustomCosts(req *pb.CustomCostRequest) []*pb.CustomCostResponse {
	start := req.GetStart().AsTime().UTC()
	end := req.GetEnd().AsTime().UTC()
	if start.IsZero() || end.IsZero() {
		now := time.Now().UTC()
		start = time.Date(now.Year(), now.Month(), now.Day()-1, 0, 0, 0, 0, time.UTC)
		end = start.Add(24 * time.Hour)
	}

	return []*pb.CustomCostResponse{
		{
			CostSource: "observability",
			Domain:     "seed-external",
			Version:    "v1",
			Currency:   "USD",
			Start:      timestamppb.New(start),
			End:        timestamppb.New(end),
			Costs: []*pb.CustomCost{
				{
					Zone:           "us-east-1",
					AccountName:    "seed-account",
					ChargeCategory: "Usage",
					Description:    "Seeded APM hosts",
					ResourceName:   "apm-prod-cluster",
					ResourceType:   "apm_host",
					Id:             "seed-ext-1",
					ProviderId:     "seed-ext-apm-1",
					BilledCost:     12.50,
					ListCost:       15.00,
					ListUnitPrice:  1.50,
					UsageQuantity:  10,
					UsageUnit:      "host-hours",
					Labels: map[string]string{
						"env": "e2e-seed",
					},
				},
				{
					Zone:           "us-east-1",
					AccountName:    "seed-account",
					ChargeCategory: "Usage",
					Description:    "Seeded log ingestion",
					ResourceName:   "logs-prod",
					ResourceType:   "log_ingest",
					Id:             "seed-ext-2",
					ProviderId:     "seed-ext-logs-1",
					BilledCost:     7.50,
					ListCost:       9.00,
					ListUnitPrice:  0.90,
					UsageQuantity:  10,
					UsageUnit:      "gb",
					Labels: map[string]string{
						"env": "e2e-seed",
					},
				},
			},
		},
	}
}

func main() {
	plugin.Serve(&plugin.ServeConfig{
		HandshakeConfig: plugin.HandshakeConfig{
			ProtocolVersion:  1,
			MagicCookieKey:   "PLUGIN_NAME",
			MagicCookieValue: "seed",
		},
		Plugins: map[string]plugin.Plugin{
			"CustomCostSource": &ocplugin.CustomCostPlugin{
				Impl: &SeedCustomCostSource{},
			},
		},
		GRPCServer: plugin.DefaultGRPCServer,
	})
}
