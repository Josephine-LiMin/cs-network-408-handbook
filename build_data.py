# -*- coding: utf-8 -*-
"""
build_data.py: 无损解析《计算机网络学习手册.md》为前端结构化数据 data/handbook_data.js，
并复制所有真题配图到 assets/，同时进行 144 题全量数据完整性校验。
"""

import json
import os
import re
import shutil

OUT_DIR = os.path.dirname(os.path.abspath(__file__))
PARENT_DIR = os.path.dirname(OUT_DIR)
SOURCE_MD = os.path.join(PARENT_DIR, '计算机网络学习手册.md')
SOURCE_ASSETS = os.path.join(PARENT_DIR, 'assets')
OUT_JS = os.path.join(OUT_DIR, 'data', 'handbook_data.js')
OUT_MANIFEST = os.path.join(OUT_DIR, 'data', 'manifest.json')
OUT_ASSETS = os.path.join(OUT_DIR, 'assets')

# 练习分组 ID -> 知识点小节 ID 映射关系（严格对应手册知识点）
PRACTICE_TO_SECTION_MAP = {
    # 第 01 部分
    '1.2': ['1.2'],
    '1.3': ['1.3'],
    '1.4': ['1.4'],
    # 第 02 部分
    '2.1': ['2.1'],
    '2.2': ['2.2'],
    '2.3': ['2.3'],
    '2.4': ['2.4'],
    '2.5': ['2.5'],
    '2.6': ['2.6'],
    # 第 03 部分
    '3.1': ['3.1'],
    '3.2': ['3.2'],
    '3.4': ['3.3'],
    '3.5': ['3.3'],
    '3.6': ['3.3'],
    '3.7': ['3.3'],
    '3.8': ['3.4'],
    # 第 04 部分
    '4.1': ['4.1'],
    '4.2': ['4.2'],
    '4.3': ['4.3'],
    '4.4': ['4.4'],
    '4.5': ['4.5'],
    '4.6': ['4.6'],
    '4.7': ['4.7'],
    # 第 05 部分
    '5.1': ['5.1', '5.2'],
    '5.3': ['5.3'],
    '5.5': ['5.4'],
    '5.6': ['5.4'],
    '5.7': ['5.5'],
    '5.8': ['5.6'],
    '5.9': ['5.7'],
    '5.10': ['5.8'],
    # 第 06 部分
    '6.1': ['6.1'],
    '6.2': ['6.2'],
    '6.4': ['6.3', '6.4'],
    '6.6': ['6.5'],
    # 第 07 部分
    '7.1': ['7.1'],
    '7.2': ['7.2'],
    '7.3': ['7.3', '7.4'],
    '7.5': ['7.5'],
    '7.6': ['7.5'],
    '7.7': ['7.6'],
    '7.8': ['7.6'],
    # 第 08 部分
    '8.1': ['8.1'],
    '8.2': ['8.2'],
    '8.3': ['8.3'],
    '8.5': ['8.4'],
    '8.6': ['8.5'],
    '8.7': ['8.6'],
    # 第 09 部分
    '9.1': ['9.1'],
    '9.2': ['9.2'],
}


def parse_options(options_text, qid):
    """把 `- **A**. xxx` 格式的 4 个选项解析为结构化数组"""
    opts = []
    # 支持多行选项
    lines = options_text.strip().splitlines()
    current_key = None
    current_lines = []

    for line in lines:
        m = re.match(r'^-\s*\*\*([A-D])\*\*\.\s*(.*)$', line.strip())
        if m:
            if current_key is not None:
                opts.append({
                    'key': current_key,
                    'textMarkdown': '\n'.join(current_lines).strip()
                })
            current_key = m.group(1)
            current_lines = [m.group(2)]
        else:
            if current_key is not None:
                current_lines.append(line)

    if current_key is not None:
        opts.append({
            'key': current_key,
            'textMarkdown': '\n'.join(current_lines).strip()
        })

    if len(opts) != 4 or [o['key'] for o in opts] != ['A', 'B', 'C', 'D']:
        raise ValueError(f"Question {qid} options parse error: {opts}")
    return opts


def parse_question_block(block, chapter_id, chapter_title, group_id, group_title):
    """解析单个 ##### 【YYYY 年第 NN 题】 块"""
    header_m = re.match(
        r'^##### 【(\d{4}) 年第 (\d+) 题】（原题编号：【(\d{4}-\d+)】\s*·\s*考点：([^\n]*)）',
        block.strip()
    )
    if not header_m:
        raise ValueError(f"Failed to parse question header: {block[:120]}")

    year = int(header_m.group(1))
    num = int(header_m.group(2))
    qid = header_m.group(3).strip()
    tag = header_m.group(4).strip()

    # 提取题干
    stem_marker = '**【试题题干】**'
    opt_marker = '**【选项】**'
    ans_marker = '> **【正确答案】**：'
    details_start_m = re.search(r'<details open>\s*<summary>.*?</summary>', block, re.DOTALL)
    details_end_idx = block.rfind('</details>')

    idx_stem = block.find(stem_marker)
    idx_opt = block.find(opt_marker)
    idx_ans = block.find(ans_marker)

    if idx_stem == -1 or idx_opt == -1 or idx_ans == -1 or not details_start_m or details_end_idx == -1:
        raise ValueError(f"Question {qid} missing required markers!")

    stem_md = block[idx_stem + len(stem_marker):idx_opt].strip()
    options_md = block[idx_opt + len(opt_marker):idx_ans].strip()

    ans_line = block[idx_ans + len(ans_marker):details_start_m.start()].strip()
    ans_m = re.search(r'`?([A-D])`?', ans_line)
    if not ans_m:
        raise ValueError(f"Question {qid} missing answer in: {ans_line}")
    answer = ans_m.group(1)

    explanation_md = block[details_start_m.end():details_end_idx].strip()

    options = parse_options(options_md, qid)

    # 对应的知识点小节列表
    target_sections = PRACTICE_TO_SECTION_MAP.get(group_id, [group_id])

    return {
        'id': qid,
        'year': year,
        'num': num,
        'title': f'{year} 年第 {num} 题',
        'tag': tag,
        'chapterId': chapter_id,
        'chapterTitle': chapter_title,
        'practiceGroupId': group_id,
        'practiceGroupTitle': group_title,
        'sectionIds': target_sections,
        'stemMarkdown': stem_md,
        'options': options,
        'answer': answer,
        'explanationMarkdown': explanation_md,
    }


def parse_chapter(part_text, chapter_num):
    """解析第 01 ~ 10 部分"""
    lines = part_text.strip().splitlines()
    chapter_title = lines[0].lstrip('#').strip()
    chapter_id = f'ch{chapter_num:02d}'

    # 抽取短标题，例如 "01. 网络基础与体系结构"
    short_m = re.match(r'第 (\d{2}) 部分\s*(.+)', chapter_title)
    short_title = f"{short_m.group(1)}. {short_m.group(2)}" if short_m else chapter_title

    # 分离知识区与真题区
    prac_split_marker = '## 🎯 历年真题实战训练与深度解析'
    if prac_split_marker in part_text:
        know_raw, prac_raw = part_text.split(prac_split_marker, 1)
    else:
        know_raw, prac_raw = part_text, ''

    # 去掉首行标题后拆出导读和各 ## X.Y 小节
    know_body = '\n'.join(know_raw.strip().splitlines()[1:]).strip()
    sec_splits = re.split(r'\n(?=## \d+\.\d+\s+)', '\n' + know_body)
    intro_md = sec_splits[0].strip()
    # 去掉末尾孤立分割线 ---
    intro_md = re.sub(r'\n+---\s*$', '', intro_md).strip()

    sections = []
    for sec_block in sec_splits[1:]:
        sec_lines = sec_block.strip().splitlines()
        sec_heading = sec_lines[0].lstrip('#').strip()
        sec_id_m = re.match(r'^(\d+\.\d+)\s+(.*)$', sec_heading)
        if not sec_id_m:
            raise ValueError(f"Unexpected section heading in {chapter_id}: {sec_heading}")
        sec_id = sec_id_m.group(1)
        sec_rest_title = sec_id_m.group(2).strip()
        # 简短标题（去掉冒号后的长副标题，保留用于侧边栏）
        short_sec_title = f"{sec_id} {sec_rest_title.split('：')[0].strip()}"

        sec_content = '\n'.join(sec_lines[1:]).strip()
        sec_content = re.sub(r'\n+---\s*$', '', sec_content).strip()

        sections.append({
            'id': sec_id,
            'chapterId': chapter_id,
            'title': sec_heading,
            'shortTitle': short_sec_title,
            'markdown': sec_content,
            'questionIds': []  # 稍后填充关联题号
        })

    # 解析真题区
    practice_groups = []
    questions = []
    footer_note_md = ''

    if prac_raw.strip():
        # 检查是否有跨章说明（如第 01 部分末尾的 > [!NOTE] 本章真题收录与交叉引用说明）
        note_marker = '\n> [!NOTE]\n> **本章真题收录与交叉引用说明'
        if note_marker in prac_raw:
            prac_main, footer_note_md = prac_raw.split(note_marker, 1)
            footer_note_md = '> [!NOTE]\n> **本章真题收录与交叉引用说明' + footer_note_md.strip()
        else:
            prac_main = prac_raw

        # 按 ### X.Y ... 历年真题实战 分组
        group_splits = re.split(r'\n(?=### \d+\.\d+[^\n]*历年真题实战)', prac_main)
        for grp in group_splits[1:]:
            grp_lines = grp.strip().splitlines()
            grp_title = grp_lines[0].lstrip('#').strip()
            grp_id_m = re.match(r'^(\d+\.\d+)\s+', grp_title)
            grp_id = grp_id_m.group(1) if grp_id_m else ''

            grp_body = '\n'.join(grp_lines[1:])
            q_blocks = re.split(r'\n(?=##### 【\d{4} 年第 \d+ 题】)', '\n' + grp_body)

            grp_qids = []
            for qb in q_blocks:
                qb_s = qb.strip()
                if not qb_s.startswith('##### 【'):
                    continue
                q_obj = parse_question_block(qb_s, chapter_id, chapter_title, grp_id, grp_title)
                questions.append(q_obj)
                grp_qids.append(q_obj['id'])

            practice_groups.append({
                'id': grp_id,
                'title': grp_title,
                'sectionIds': PRACTICE_TO_SECTION_MAP.get(grp_id, [grp_id]),
                'questionIds': grp_qids,
            })

    # 把题目关联回各自的知识小节
    sec_by_id = {s['id']: s for s in sections}
    for q in questions:
        for sid in q['sectionIds']:
            if sid in sec_by_id and q['id'] not in sec_by_id[sid]['questionIds']:
                sec_by_id[sid]['questionIds'].append(q['id'])

    chapter_obj = {
        'id': chapter_id,
        'num': f'{chapter_num:02d}',
        'title': chapter_title,
        'shortTitle': short_title,
        'introMarkdown': intro_md,
        'footerNoteMarkdown': footer_note_md,
        'sections': sections,
        'practiceGroups': practice_groups,
        'questionIds': [q['id'] for q in questions],
    }

    return chapter_obj, questions


def main():
    print(f"Reading {SOURCE_MD}...")
    with open(SOURCE_MD, 'r', encoding='utf-8') as f:
        full_text = f.read()

    # 按 # 第 XX 部分 分割（0 是前言和目录，1..10 是十章，11..14 是附录）
    parts = re.split(r'\n(?=# 第 \d{2} 部分)', full_text)
    assert len(parts) == 15, f"Expected 15 parts (0 + 1..14), got {len(parts)}"

    chapters = []
    all_questions = []

    for i in range(1, 11):
        ch_obj, ch_qs = parse_chapter(parts[i], i)
        chapters.append(ch_obj)
        all_questions.extend(ch_qs)
        print(f"Parsed {ch_obj['id']} ({ch_obj['shortTitle']}): {len(ch_obj['sections'])} sections, {len(ch_qs)} questions")

    # 解析附录 11..14
    references = []
    ref_ids = ['ch11', 'ch12', 'ch13', 'ch14']
    ref_short = ['11. 核心公式与解题套路', '12. 易混概念对比矩阵', '13. 专业术语速查表', '14. 144题收录审计报告']
    for idx, part_idx in enumerate(range(11, 15)):
        p_text = parts[part_idx].strip()
        p_lines = p_text.splitlines()
        p_title = p_lines[0].lstrip('#').strip()
        p_body = '\n'.join(p_lines[1:]).strip()
        references.append({
            'id': ref_ids[idx],
            'title': p_title,
            'shortTitle': ref_short[idx],
            'markdown': p_body,
        })

    # === 严格完整性校验 ===
    qids = [q['id'] for q in all_questions]
    unique_qids = set(qids)
    expected_144 = {f'{y}-{q}' for y in range(2009, 2027) for q in range(33, 41)}

    assert len(all_questions) == 144, f"Expected 144 questions, got {len(all_questions)}"
    assert len(unique_qids) == 144, f"Duplicate questions detected! Unique={len(unique_qids)}"
    assert unique_qids == expected_144, f"Mismatch with 2009-2026 144 IDs! Missing={expected_144 - unique_qids}"

    # 校验所有章节中引用到的图片并复制到 assets/
    referenced_imgs = set()
    for ch in chapters:
        referenced_imgs.update(re.findall(r'!\[.*?\]\((assets/[^)]+)\)', ch['introMarkdown']))
        for sec in ch['sections']:
            referenced_imgs.update(re.findall(r'!\[.*?\]\((assets/[^)]+)\)', sec['markdown']))
    for q in all_questions:
        referenced_imgs.update(re.findall(r'!\[.*?\]\((assets/[^)]+)\)', q['stemMarkdown']))
        referenced_imgs.update(re.findall(r'!\[.*?\]\((assets/[^)]+)\)', q['explanationMarkdown']))
        for opt in q['options']:
            referenced_imgs.update(re.findall(r'!\[.*?\]\((assets/[^)]+)\)', opt['textMarkdown']))

    copied_count = 0
    for rel_path in sorted(referenced_imgs):
        fname = os.path.basename(rel_path)
        src_p = os.path.join(SOURCE_ASSETS, fname)
        dst_p = os.path.join(OUT_ASSETS, fname)
        if not os.path.exists(src_p):
            raise FileNotFoundError(f"Missing source image: {src_p}")
        shutil.copy2(src_p, dst_p)
        copied_count += 1

    print(f"Verified and copied {copied_count} referenced images to {OUT_ASSETS}")

    total_sections = sum(len(c['sections']) for c in chapters)
    course_meta = {
        'title': '计算机网络',
        'subtitle': '408 统考 18 年（2009—2026）零基础学习与云端刷题平台',
        'totalChapters': len(chapters),
        'totalSections': total_sections,
        'totalQuestions': len(all_questions),
    }

    questions_map = {q['id']: q for q in all_questions}

    # 写出 JS 数据包（前端直接挂载到 window.HANDBOOK_DATA）
    payload = {
        'meta': course_meta,
        'chapters': chapters,
        'questionsMap': questions_map,
        'questionOrder': qids,
        'references': references,
    }

    js_content = (
        "// 自动生成自《计算机网络学习手册.md》，请勿手动修改\n"
        f"window.HANDBOOK_DATA = {json.dumps(payload, ensure_ascii=False)};\n"
    )
    with open(OUT_JS, 'w', encoding='utf-8') as f:
        f.write(js_content)

    # 写出简要校验清单 manifest.json
    manifest = {
        'meta': course_meta,
        'chaptersSummary': [
            {
                'id': c['id'],
                'title': c['shortTitle'],
                'sectionCount': len(c['sections']),
                'sectionIds': [s['id'] for s in c['sections']],
                'questionCount': len(c['questionIds']),
                'questionIds': c['questionIds'],
            }
            for c in chapters
        ],
        'totalUniqueQuestions': len(unique_qids),
        'missingQuestions': [],
        'duplicateQuestions': [],
        'imagesCount': copied_count,
    }
    with open(OUT_MANIFEST, 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print(f"\nSUCCESS!")
    print(f"  Chapters: {len(chapters)}")
    print(f"  Sections: {total_sections}")
    print(f"  Questions: {len(all_questions)} (Unique: {len(unique_qids)}, Missing: 0, Duplicates: 0)")
    print(f"  Data file: {OUT_JS} ({os.path.getsize(OUT_JS)} bytes)")


if __name__ == '__main__':
    main()
