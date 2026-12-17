// Derived from @patdx/kuromoji 1.0.4 (Apache-2.0). Prefix search returns row IDs directly.
// src/viterbi/ViterbiNode.ts
var ViterbiNode = class {
  start_pos;
  length;
  name;
  cost;
  left_id;
  right_id;
  prev;
  surface_form;
  shortest_cost;
  type;
  constructor(node_name, node_cost, start_pos, length, type, left_id, right_id, surface_form) {
    this.name = node_name;
    this.cost = node_cost;
    this.start_pos = start_pos;
    this.length = length;
    this.left_id = left_id;
    this.right_id = right_id;
    this.prev = null;
    this.surface_form = surface_form;
    if (type === "BOS") {
      this.shortest_cost = 0;
    } else {
      this.shortest_cost = Number.MAX_VALUE;
    }
    this.type = type;
  }
};
var ViterbiNode_default = ViterbiNode;

// src/viterbi/ViterbiLattice.ts
var ViterbiLattice = class {
  nodes_end_at;
  eos_pos;
  constructor() {
    this.nodes_end_at = [];
    this.nodes_end_at[0] = [new ViterbiNode_default(-1, 0, 0, 0, "BOS", 0, 0, "")];
    this.eos_pos = 1;
  }
  append(node) {
    const last_pos = node.start_pos + node.length - 1;
    if (this.eos_pos < last_pos) {
      this.eos_pos = last_pos;
    }
    let prev_nodes = this.nodes_end_at[last_pos];
    if (prev_nodes == null) {
      prev_nodes = [];
    }
    prev_nodes.push(node);
    this.nodes_end_at[last_pos] = prev_nodes;
  }
  appendEos() {
    const last_index = this.nodes_end_at.length;
    this.eos_pos++;
    this.nodes_end_at[last_index] = [
      new ViterbiNode_default(-1, 0, this.eos_pos, 0, "EOS", 0, 0, "")
    ];
  }
};
var ViterbiLattice_default = ViterbiLattice;

// src/util/SurrogateAwareString.ts
var SurrogateAwareString = class _SurrogateAwareString {
  length;
  str;
  index_mapping;
  constructor(str) {
    this.str = str;
    this.index_mapping = [];
    for (let pos = 0; pos < str.length; pos++) {
      const ch = str.charAt(pos);
      this.index_mapping.push(pos);
      if (_SurrogateAwareString.isSurrogatePair(ch)) {
        pos++;
      }
    }
    this.length = this.index_mapping.length;
  }
  slice(index) {
    if (this.index_mapping.length <= index) {
      return "";
    }
    const surrogate_aware_index = this.index_mapping[index];
    return this.str.slice(surrogate_aware_index);
  }
  charAt(index) {
    if (this.str.length <= index) {
      return "";
    }
    const surrogate_aware_start_index = this.index_mapping[index];
    const surrogate_aware_end_index = this.index_mapping[index + 1];
    if (surrogate_aware_end_index == null) {
      return this.str.slice(surrogate_aware_start_index);
    }
    return this.str.slice(
      surrogate_aware_start_index,
      surrogate_aware_end_index
    );
  }
  charCodeAt(index) {
    if (this.index_mapping.length <= index) {
      return NaN;
    }
    const surrogate_aware_index = this.index_mapping[index];
    const upper = this.str.charCodeAt(surrogate_aware_index);
    let lower;
    if (upper >= 55296 && upper <= 56319 && surrogate_aware_index < this.str.length) {
      lower = this.str.charCodeAt(surrogate_aware_index + 1);
      if (lower >= 56320 && lower <= 57343) {
        return (upper - 55296) * 1024 + lower - 56320 + 65536;
      }
    }
    return upper;
  }
  toString() {
    return this.str;
  }
  static isSurrogatePair(ch) {
    const utf16_code = ch.charCodeAt(0);
    if (utf16_code >= 55296 && utf16_code <= 56319) {
      return true;
    } else {
      return false;
    }
  }
};
var SurrogateAwareString_default = SurrogateAwareString;

// src/viterbi/ViterbiBuilder.ts
var ViterbiBuilder = class {
  trie;
  token_info_dictionary;
  unknown_dictionary;
  constructor(dic) {
    this.trie = dic.trie;
    this.token_info_dictionary = dic.token_info_dictionary;
    this.unknown_dictionary = dic.unknown_dictionary;
  }
  build(sentence_str) {
    const lattice = new ViterbiLattice_default();
    const sentence = new SurrogateAwareString_default(sentence_str);
    let key, trie_id, left_id, right_id, word_cost;
    for (let pos = 0; pos < sentence.length; pos++) {
      const tail = sentence.slice(pos);
      const vocabulary = this.trie.commonPrefixSearch(tail);
      for (let n = 0; n < vocabulary.length; n++) {
        trie_id = vocabulary[n].v;
        key = vocabulary[n].k;
        const token_info_ids = trie_id;
        for (let i = 0; i < token_info_ids.length; i++) {
          const token_info_id = parseInt(
            // @ts-expect-error Argument of type 'number' is not assignable to parameter of type 'string'.ts(2345)
            token_info_ids[i]
          );
          left_id = this.token_info_dictionary.dictionary.getShort(token_info_id);
          right_id = this.token_info_dictionary.dictionary.getShort(
            token_info_id + 2
          );
          word_cost = this.token_info_dictionary.dictionary.getShort(
            token_info_id + 4
          );
          lattice.append(
            new ViterbiNode_default(
              token_info_id,
              word_cost,
              pos + 1,
              key.length,
              "KNOWN",
              left_id,
              right_id,
              key
            )
          );
        }
      }
      const surrogate_aware_tail = new SurrogateAwareString_default(tail);
      const head_char = new SurrogateAwareString_default(surrogate_aware_tail.charAt(0));
      const head_char_class = this.unknown_dictionary.lookup(
        head_char.toString()
      );
      if (!head_char_class) {
        throw new Error("Unknown character: " + head_char);
      }
      if (vocabulary == null || vocabulary.length === 0 || head_char_class.is_always_invoke === 1) {
        key = head_char;
        if (head_char_class.is_grouping === 1 && 1 < surrogate_aware_tail.length) {
          for (let k = 1; k < surrogate_aware_tail.length; k++) {
            const next_char = surrogate_aware_tail.charAt(k);
            const next_char_class = this.unknown_dictionary.lookup(next_char);
            if (head_char_class.class_name !== next_char_class.class_name) {
              break;
            }
            key += next_char;
          }
        }
        const unk_ids = this.unknown_dictionary.target_map[head_char_class.class_id];
        for (let j = 0; j < unk_ids.length; j++) {
          const unk_id = parseInt(
            // @ts-expect-error Argument of type 'number' is not assignable to parameter of type 'string'.ts(2345)
            unk_ids[j]
          );
          left_id = this.unknown_dictionary.dictionary.getShort(unk_id);
          right_id = this.unknown_dictionary.dictionary.getShort(unk_id + 2);
          word_cost = this.unknown_dictionary.dictionary.getShort(unk_id + 4);
          lattice.append(
            new ViterbiNode_default(
              unk_id,
              word_cost,
              pos + 1,
              key.length,
              "UNKNOWN",
              left_id,
              right_id,
              key.toString()
            )
          );
        }
      }
    }
    lattice.appendEos();
    return lattice;
  }
};
var ViterbiBuilder_default = ViterbiBuilder;

// src/viterbi/ViterbiSearcher.ts
var ViterbiSearcher = class {
  connection_costs;
  constructor(connection_costs) {
    this.connection_costs = connection_costs;
  }
  search(lattice) {
    lattice = this.forward(lattice);
    return this.backward(lattice);
  }
  forward(lattice) {
    let i, j, k;
    for (i = 1; i <= lattice.eos_pos; i++) {
      const nodes = lattice.nodes_end_at[i];
      if (nodes == null) {
        continue;
      }
      for (j = 0; j < nodes.length; j++) {
        const node = nodes[j];
        let cost = Number.MAX_VALUE;
        let shortest_prev_node = null;
        const prev_nodes = lattice.nodes_end_at[node.start_pos - 1];
        if (prev_nodes == null) {
          continue;
        }
        for (k = 0; k < prev_nodes.length; k++) {
          const prev_node = prev_nodes[k];
          let edge_cost;
          if (node.left_id == null || prev_node.right_id == null) {
            console.log("Left or right is null");
            edge_cost = 0;
          } else {
            edge_cost = this.connection_costs.get(
              prev_node.right_id,
              node.left_id
            );
          }
          const _cost = prev_node.shortest_cost + edge_cost + node.cost;
          if (_cost < cost) {
            shortest_prev_node = prev_node;
            cost = _cost;
          }
        }
        node.prev = shortest_prev_node;
        node.shortest_cost = cost;
      }
    }
    return lattice;
  }
  backward(lattice) {
    const shortest_path = [];
    const eos = lattice.nodes_end_at[lattice.nodes_end_at.length - 1][0];
    let node_back = eos.prev;
    if (node_back == null) {
      return [];
    }
    while (node_back.type !== "BOS") {
      shortest_path.push(node_back);
      if (node_back.prev == null) {
        return [];
      }
      node_back = node_back.prev;
    }
    return shortest_path.reverse();
  }
};
var ViterbiSearcher_default = ViterbiSearcher;

// src/util/IpadicFormatter.ts
var IpadicFormatter = class {
  formatEntry(word_id, position, type, features) {
    const token = {};
    token.word_id = word_id;
    token.word_type = type;
    token.word_position = position;
    token.surface_form = features[0];
    token.pos = features[1];
    token.pos_detail_1 = features[2];
    token.pos_detail_2 = features[3];
    token.pos_detail_3 = features[4];
    token.conjugated_type = features[5];
    token.conjugated_form = features[6];
    token.basic_form = features[7];
    token.reading = features[8];
    token.pronunciation = features[9];
    return token;
  }
  formatUnknownEntry(word_id, position, type, features, surface_form) {
    const token = {};
    token.word_id = word_id;
    token.word_type = type;
    token.word_position = position;
    token.surface_form = surface_form;
    token.pos = features[1];
    token.pos_detail_1 = features[2];
    token.pos_detail_2 = features[3];
    token.pos_detail_3 = features[4];
    token.conjugated_type = features[5];
    token.conjugated_form = features[6];
    token.basic_form = features[7];
    return token;
  }
};
var IpadicFormatter_default = IpadicFormatter;

// src/Tokenizer.ts
var PUNCTUATION = /、|。/;
var Tokenizer = class _Tokenizer {
  token_info_dictionary;
  unknown_dictionary;
  viterbi_builder;
  viterbi_searcher;
  formatter;
  constructor(dic) {
    this.token_info_dictionary = dic.token_info_dictionary;
    this.unknown_dictionary = dic.unknown_dictionary;
    this.viterbi_builder = new ViterbiBuilder_default(dic);
    this.viterbi_searcher = new ViterbiSearcher_default(dic.connection_costs);
    this.formatter = new IpadicFormatter_default();
  }
  tokenize(text) {
    const sentences = _Tokenizer.splitByPunctuation(text);
    const tokens = [];
    for (let i = 0; i < sentences.length; i++) {
      const sentence = sentences[i];
      this.tokenizeForSentence(sentence, tokens);
    }
    return tokens;
  }
  tokenizeForSentence(sentence, tokens) {
    if (tokens == null) {
      tokens = [];
    }
    const lattice = this.getLattice(sentence);
    const best_path = this.viterbi_searcher.search(lattice);
    let last_pos = 0;
    if (tokens.length > 0) {
      last_pos = tokens[tokens.length - 1].word_position;
    }
    for (let j = 0; j < best_path.length; j++) {
      const node = best_path[j];
      let token;
      let features;
      let features_line;
      if (node.type === "KNOWN") {
        features_line = this.token_info_dictionary.getFeatures(
          // @ts-expect-error Argument of type 'number' is not assignable to parameter of type 'string'.ts(2345)
          node.name
        );
        if (features_line == null) {
          features = [];
        } else {
          features = features_line.split(",");
        }
        token = this.formatter.formatEntry(
          node.name,
          last_pos + node.start_pos,
          node.type,
          features
        );
      } else if (node.type === "UNKNOWN") {
        features_line = this.unknown_dictionary.getFeatures(
          // @ts-expect-error Argument of type 'number' is not assignable to parameter of type 'string'.ts(2345)
          node.name
        );
        if (features_line == null) {
          features = [];
        } else {
          features = features_line.split(",");
        }
        token = this.formatter.formatUnknownEntry(
          node.name,
          last_pos + node.start_pos,
          node.type,
          features,
          node.surface_form
        );
      } else {
        token = this.formatter.formatEntry(
          node.name,
          last_pos + node.start_pos,
          node.type,
          []
        );
      }
      tokens.push(token);
    }
    return tokens;
  }
  getLattice(text) {
    return this.viterbi_builder.build(text);
  }
  static splitByPunctuation(input) {
    const sentences = [];
    let tail = input;
    while (true) {
      if (tail === "") {
        break;
      }
      const index = tail.search(PUNCTUATION);
      if (index < 0) {
        sentences.push(tail);
        break;
      }
      sentences.push(tail.substring(0, index + 1));
      tail = tail.substring(index + 1);
    }
    return sentences;
  }
};
export {Tokenizer};
