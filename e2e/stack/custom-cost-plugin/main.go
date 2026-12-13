package main

import (
	"fmt"
	"time"

	"github.com/hashicorp/go-plugin"
	"github.com/opencost/opencost/core/pkg/model/pb"
	ocplugin "github.com/opencost/opencost/core/pkg/plugin"
	"google.golang.org/protobuf/types/known/timestamppb"
)

// SeedCustomCostSource is a disposable, credential-free OpenCost CustomCostSource
// plugin for E2E stack reconciliation (R08/R27). It emits one resolution-sized
// CustomCostResponse per bucket across [start, end), allocating deterministic
// completed-UTC-day (yesterday) charges proportionally so 24 hourly buckets and
// 1 daily bucket both total exactly $20.00 ($12.50 APM + $7.50 logs) while
// multi-day requests emit properly indexed empty responses for non-seeded days.
type SeedCustomCostSource struct{}

func (s *SeedCustomCostSource) GetCustomCosts(req *pb.CustomCostRequest) []*pb.CustomCostResponse {
	now := time.Now().UTC()
	yesterdayStart := time.Date(now.Year(), now.Month(), now.Day()-1, 0, 0, 0, 0, time.UTC)
	yesterdayEnd := yesterdayStart.Add(24 * time.Hour)

	start := yesterdayStart
	end := yesterdayEnd
	if req.GetStart() != nil && !req.GetStart().AsTime().IsZero() {
		start = req.GetStart().AsTime().UTC()
	}
	if req.GetEnd() != nil && !req.GetEnd().AsTime().IsZero() {
		end = req.GetEnd().AsTime().UTC()
	}
	if !end.After(start) {
		end = start.Add(24 * time.Hour)
	}

	res := 24 * time.Hour
	if req.GetResolution() != nil && req.GetResolution().AsDuration() > 0 {
		res = req.GetResolution().AsDuration()
	}

	var responses []*pb.CustomCostResponse
	daySeconds := (24 * time.Hour).Seconds()

	for cur := start; cur.Before(end); cur = cur.Add(res) {
		next := cur.Add(res)
		if next.After(end) {
			next = end
		}

		// Compute overlap with the seeded completed UTC day [yesterdayStart, yesterdayEnd)
		ovStart := cur
		if yesterdayStart.After(ovStart) {
			ovStart = yesterdayStart
		}
		ovEnd := next
		if yesterdayEnd.Before(ovEnd) {
			ovEnd = yesterdayEnd
		}

		var costs []*pb.CustomCost
		if ovEnd.After(ovStart) {
			fraction := float32(ovEnd.Sub(ovStart).Seconds() / daySeconds)
			bucketTag := cur.Format("20060102T1504")
			costs = []*pb.CustomCost{
				{
					Zone:           "us-east-1",
					AccountName:    "seed-account",
					ChargeCategory: "Usage",
					Description:    "Seeded APM hosts",
					ResourceName:   "apm-prod-cluster",
					ResourceType:   "apm_host",
					Id:             fmt.Sprintf("seed-ext-1-%s", bucketTag),
					ProviderId:     "seed-ext-apm-1",
					BilledCost:     12.50 * fraction,
					ListCost:       15.00 * fraction,
					ListUnitPrice:  1.50,
					UsageQuantity:  10 * fraction,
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
					Id:             fmt.Sprintf("seed-ext-2-%s", bucketTag),
					ProviderId:     "seed-ext-logs-1",
					BilledCost:     7.50 * fraction,
					ListCost:       9.00 * fraction,
					ListUnitPrice:  0.90,
					UsageQuantity:  10 * fraction,
					UsageUnit:      "gb",
					Labels: map[string]string{
						"env": "e2e-seed",
					},
				},
			}
		}

		responses = append(responses, &pb.CustomCostResponse{
			CostSource: "observability",
			Domain:     "seed-external",
			Version:    "v1",
			Currency:   "USD",
			Start:      timestamppb.New(cur),
			End:        timestamppb.New(next),
			Costs:      costs,
		})
	}

	return responses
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
