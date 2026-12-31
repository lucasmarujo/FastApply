// Package ats gives a résumé its official score: how well the systems that companies use to filter résumés read it.
//
// The rules are in rubric.json, and cases.json has the expected answers. The robot computes the same score in
// apply_automation/curriculo/ats.mjs from the same two files. The patterns must mean the same in Go and in
// JavaScript, so they avoid \s, \w and lookarounds.
package ats

import (
	_ "embed"
	"encoding/json"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"golang.org/x/text/unicode/norm"
)

// Result is one evaluation. It carries nothing from the résumé besides counts and the words that the jobs ask for.
type Result struct {
	// Version is the one of the rubric that gave this score.
	Version string `json:"versao"`
	// Score is in tenths, from 0 to 100: 59 is 5.9. It is never a fraction, so a limit is compared exactly.
	Score    int         `json:"nota"`
	Band     string      `json:"faixa"`
	Criteria []Criterion `json:"criterios"`
	// Present and Gaps are the words the jobs ask for, the most asked first.
	Present []Word `json:"presentes"`
	Gaps    []Word `json:"lacunas"`
	// Missing says what to improve, in the order of the criteria.
	Missing []string `json:"falta"`
}

type Criterion struct {
	ID     string `json:"id"`
	Name   string `json:"nome"`
	Points int    `json:"pontos"`
	Max    int    `json:"maximo"`
	Tip    string `json:"dica"`
}

type Word struct {
	Text string `json:"palavra"`
	Jobs int    `json:"vagas"`
}

type criterionRule struct {
	Name    string `json:"nome"`
	Weight  int    `json:"peso"`
	Right   string `json:"certo"`
	Missing string `json:"falta"`
}

type namedPattern struct {
	Name    string  `json:"nome"`
	Pattern pattern `json:"padrao"`
}

type rules struct {
	Version string `json:"versao"`
	// Bands go from the highest to the one that starts at 0.
	Bands []struct {
		ID  string `json:"id"`
		Min int    `json:"minimo"`
	} `json:"faixas"`
	NoResume struct {
		Band string `json:"faixa"`
		Tip  string `json:"dica"`
	} `json:"semCurriculo"`
	Words struct {
		criterionRule
		Show   int    `json:"mostrar"`
		NoJobs string `json:"semVagas"`
	} `json:"palavras"`
	Sections struct {
		criterionRule
		Title pattern        `json:"titulo"`
		Items []namedPattern `json:"itens"`
	} `json:"secoes"`
	Results struct {
		criterionRule
		GoalPercent int     `json:"metaPorCento"`
		Item        pattern `json:"item"`
		NoItems     string  `json:"semItens"`
	} `json:"resultados"`
	Contact struct {
		criterionRule
		Items []namedPattern `json:"itens"`
	} `json:"contato"`
	Reading struct {
		criterionRule
		Discount int `json:"desconto"`
		Problems []struct {
			Pattern pattern `json:"padrao"`
			When    string  `json:"quando"`
			Tip     string  `json:"dica"`
		} `json:"problemas"`
	} `json:"leitura"`
	Size struct {
		criterionRule
		Min int `json:"minimo"`
		Max int `json:"maximo"`
	} `json:"tamanho"`
}

// pattern is compiled as the rubric is read.
type pattern struct{ *regexp.Regexp }

func (p *pattern) UnmarshalText(text []byte) (err error) {
	p.Regexp, err = regexp.Compile(string(text))
	return err
}

//go:embed rubric.json
var rubricFile []byte

var rubric = func() (r rules) {
	if err := json.Unmarshal(rubricFile, &r); err != nil {
		panic(err) // the file is part of the program, and every test reads it
	}
	return r
}()

var (
	comment    = regexp.MustCompile(`(?m)(^|[^\\])%[^\n]*`)
	block      = regexp.MustCompile(`\\(begin|end)\{[^}]*\}(\[[^\]]*\])?`)
	escaped    = regexp.MustCompile(`\\([%&$#_])`)
	command    = regexp.MustCompile(`\\[a-zA-Z]+\*?(\[[^\]]*\])?`)
	leftover   = regexp.MustCompile(`[{}~\\]`)
	whitespace = regexp.MustCompile(`[\s\v\p{Z}\x{feff}]+`) // what \s means in JavaScript
	digit      = regexp.MustCompile(`[0-9]`)
	lineBreaks = strings.NewReplacer("\r\n", "\n", "\r", "\n")
)

// Evaluate scores a résumé in LaTeX against the words that each job asks for.
func Evaluate(tex string, jobs [][]string) Result {
	source := withoutComments(lineBreaks.Replace(tex))
	text := plainText(source)
	present, gaps := split(demand(jobs), normalize(text))
	result := Result{Version: rubric.Version, Present: present, Gaps: gaps, Criteria: []Criterion{}, Missing: []string{}}
	if text == "" {
		result.Band = rubric.NoResume.Band
		result.Missing = append(result.Missing, rubric.NoResume.Tip)
		return result
	}
	result.Criteria = []Criterion{
		words(present, gaps),
		sections(source),
		results(source),
		contact(source, text),
		reading(source),
		size(text),
	}
	for _, criterion := range result.Criteria {
		result.Score += criterion.Points
		if criterion.Points < criterion.Max {
			result.Missing = append(result.Missing, criterion.Tip)
		}
	}
	result.Band = band(result.Score)
	return result
}

func band(score int) string {
	for _, b := range rubric.Bands {
		if score >= b.Min {
			return b.ID
		}
	}
	return rubric.Bands[len(rubric.Bands)-1].ID
}

func words(present, gaps []Word) Criterion {
	rule := rubric.Words
	covered, asked := 0, 0
	for _, word := range present {
		covered += word.Jobs
	}
	for _, word := range gaps {
		asked += word.Jobs
	}
	asked += covered
	if asked == 0 {
		return rule.result("palavras", rule.Weight, rule.NoJobs)
	}
	var names []string
	for _, word := range gaps[:min(rule.Show, len(gaps))] {
		names = append(names, word.Text)
	}
	tip := rule.Right
	if len(gaps) > 0 {
		tip = fill(rule.Missing, "faltam", strings.Join(names, ", "))
	}
	return rule.result("palavras", share(rule.Weight, covered, asked), tip)
}

func sections(source string) Criterion {
	rule := rubric.Sections
	var titles []string
	for _, match := range rule.Title.FindAllStringSubmatch(source, -1) {
		titles = append(titles, match[1])
	}
	return rule.checklist("secoes", rule.Items, normalize(strings.Join(titles, " | ")))
}

func results(source string) Criterion {
	rule := rubric.Results
	items := rule.Item.Split(source, -1)[1:]
	if len(items) == 0 {
		return rule.result("resultados", 0, rule.NoItems)
	}
	withNumber := 0
	for _, item := range items {
		item, _, _ = strings.Cut(item, `\end{`)
		if digit.MatchString(plainText(item)) {
			withNumber++
		}
	}
	goal := len(items) * rule.GoalPercent
	points := share(rule.Weight, min(withNumber*100, goal), goal)
	return rule.result("resultados", points, rule.tip(points, "comNumero", strconv.Itoa(withNumber), "total", strconv.Itoa(len(items))))
}

// contact also looks at the source, where some templates keep the links before the document begins.
func contact(source, text string) Criterion {
	rule := rubric.Contact
	return rule.checklist("contato", rule.Items, normalize(text+"\n"+plainText(strings.ReplaceAll(source, `\begin{document}`, " "))))
}

func reading(source string) Criterion {
	rule := rubric.Reading
	var problems []string
	for _, problem := range rule.Problems {
		if problem.Pattern.MatchString(source) == (problem.When == "tem") {
			problems = append(problems, problem.Tip)
		}
	}
	points := max(0, rule.Weight-len(problems)*rule.Discount)
	return rule.result("leitura", points, rule.tip(points, "problemas", strings.Join(problems, "; ")))
}

func size(text string) Criterion {
	rule := rubric.Size
	total, points := strings.Count(text, " ")+1, 0
	if total >= rule.Min && total <= rule.Max {
		points = rule.Weight
	}
	return rule.result("tamanho", points, rule.tip(points,
		"total", strconv.Itoa(total), "minimo", strconv.Itoa(rule.Min), "maximo", strconv.Itoa(rule.Max)))
}

func (r criterionRule) result(id string, points int, tip string) Criterion {
	return Criterion{ID: id, Name: r.Name, Points: points, Max: r.Weight, Tip: tip}
}

func (r criterionRule) tip(points int, values ...string) string {
	if points == r.Weight {
		return fill(r.Right, values...)
	}
	return fill(r.Missing, values...)
}

// checklist gives each item found the same part of the points.
func (r criterionRule) checklist(id string, items []namedPattern, text string) Criterion {
	var missing []string
	for _, item := range items {
		if !item.Pattern.MatchString(text) {
			missing = append(missing, item.Name)
		}
	}
	points := share(r.Weight, len(items)-len(missing), len(items))
	return r.result(id, points, r.tip(points, "faltam", strings.Join(missing, ", ")))
}

// share is weight × part ÷ whole, rounded half up without ever leaving the integers.
func share(weight, part, whole int) int {
	return (2*weight*part + whole) / (2 * whole)
}

// fill puts each value in the place of its {name}.
func fill(template string, values ...string) string {
	for i := 0; i < len(values); i += 2 {
		values[i] = "{" + values[i] + "}"
	}
	return strings.NewReplacer(values...).Replace(template)
}

// demand counts how many times the jobs ask for each word, the most asked first and then in the order they came.
func demand(jobs [][]string) []Word {
	var all []Word
	index := map[string]int{}
	for _, job := range jobs {
		for _, text := range job {
			key := normalize(collapse(text))
			if key == "" {
				continue
			}
			at, known := index[key]
			if !known {
				at = len(all)
				index[key] = at
				all = append(all, Word{Text: collapse(text)})
			}
			all[at].Jobs++
		}
	}
	slices.SortStableFunc(all, func(a, b Word) int { return b.Jobs - a.Jobs })
	return all
}

func split(all []Word, text string) (present, gaps []Word) {
	present, gaps = []Word{}, []Word{}
	for _, word := range all {
		if contains(text, normalize(word.Text)) {
			present = append(present, word)
		} else {
			gaps = append(gaps, word)
		}
	}
	return present, gaps
}

// contains finds the whole word, so that Java is not in JavaScript nor C in C++ and C#.
func contains(text, word string) bool {
	for from := 0; ; from++ {
		at := strings.Index(text[from:], word)
		if at < 0 {
			return false
		}
		from += at
		end := from + len(word)
		if (from == 0 || !isWord(text[from-1])) && (end == len(text) || !isWord(text[end]) && text[end] != '+' && text[end] != '#') {
			return true
		}
	}
}

func isWord(c byte) bool { return c >= 'a' && c <= 'z' || c >= '0' && c <= '9' }

func withoutComments(tex string) string { return comment.ReplaceAllString(tex, "${1}") }

// plainText is what a person reads: the document without its commands, in one line.
func plainText(source string) string {
	if start := strings.Index(source, `\begin{document}`); start >= 0 {
		source = source[start:]
	}
	source = block.ReplaceAllString(source, " ")
	source = escaped.ReplaceAllString(source, "${1}")
	source = command.ReplaceAllString(source, " ")
	return collapse(leftover.ReplaceAllString(source, " "))
}

func collapse(text string) string { return strings.Trim(whitespace.ReplaceAllString(text, " "), " ") }

// normalize drops accents and case.
func normalize(text string) string {
	return strings.ToLower(strings.Map(func(r rune) rune {
		if r >= 0x300 && r <= 0x36f {
			return -1
		}
		return r
	}, norm.NFD.String(text)))
}
