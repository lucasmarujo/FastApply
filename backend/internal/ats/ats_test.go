package ats

import (
	_ "embed"
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

// The robot's tests read the same cases.
//
//go:embed cases.json
var casesFile []byte

func TestSharedCases(t *testing.T) {
	var cases []struct {
		Name string     `json:"nome"`
		Tex  string     `json:"tex"`
		Jobs [][]string `json:"vagas"`
		Want any        `json:"esperado"`
	}
	if err := json.Unmarshal(casesFile, &cases); err != nil || len(cases) == 0 {
		t.Fatalf("%d cases, %v", len(cases), err)
	}
	for _, test := range cases {
		t.Run(test.Name, func(t *testing.T) {
			raw, err := json.Marshal(Evaluate(test.Tex, test.Jobs))
			if err != nil {
				t.Fatal(err)
			}
			var got any
			if err := json.Unmarshal(raw, &got); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(got, test.Want) {
				want, _ := json.Marshal(test.Want)
				t.Errorf("got  %s\nwant %s", raw, want)
			}
		})
	}
}

func TestEachScoreFallsInItsBand(t *testing.T) {
	for score, want := range map[int]string{
		0: "precisa_de_ajuste", 59: "precisa_de_ajuste",
		60: "passa_raspando", 79: "passa_raspando",
		80: "passa_bem", 100: "passa_bem",
	} {
		if got := band(score); got != want {
			t.Errorf("band(%d) = %q, want %q", score, got, want)
		}
	}
}

func TestTheWeightsAddUpToTen(t *testing.T) {
	r := rubric
	if total := r.Words.Weight + r.Sections.Weight + r.Results.Weight + r.Contact.Weight + r.Reading.Weight + r.Size.Weight; total != 100 {
		t.Errorf("the weights add up to %d tenths", total)
	}
	if r.Version == "" {
		t.Error("the rubric has no version")
	}
}

// The longest résumé the API accepts, against many jobs, must not hold a request.
func BenchmarkLongestResume(b *testing.B) {
	tex := strings.Repeat(`\item Reduzi 30\% em Go `, 300_000/24)
	jobs := make([][]string, 500)
	for i := range jobs {
		jobs[i] = []string{"Go", "Rust", "Kubernetes " + strings.Repeat("x", i%50)}
	}
	for b.Loop() {
		Evaluate(tex, jobs)
	}
}
