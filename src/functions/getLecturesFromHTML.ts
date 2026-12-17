import * as cheerio from "cheerio";
import { defaultLecturesAuditoryAndLaboratoryExcersisesObject } from "../constants/Constants";
import {
    IndividualLectureAuditoryOrLaboratoryExcerise,
    LecturesAuditoryAndLaboratoryExcersises,
    Season,
} from "../context/BoljsiUrnikContext";
import getNewDate from "./getNewDate";
import getSchoolYearId from "./getSchoolYearId";

export default function getLecturesFromHTML(
    // fetchana zadeva npr. iz App.tsx (useEffect hook)
    htmlAsString: string,

    // URL
    urnikURL: string,

    // zimski | letni
    seasonalPartOfUrl: Season,

    // vrednost je true če prihaja zahteva za parsanje samo vaj
    // torej ko uporabnik pritisne ikono za nastavitev in se v LectureDescription.tsx naredi request na fri urnik z ?subject=....
    extractOnlyAuditoryAndLaboratoryExcerises: boolean,

    // šolsko leto zahtevka zajamemo pred fetchem, da prehod čez polnoč ne spremeni identitete odgovora
    schoolYearId: string = getSchoolYearId(),
): LecturesAuditoryAndLaboratoryExcersises {
    if (!htmlAsString) {
        return {
            ...defaultLecturesAuditoryAndLaboratoryExcersisesObject,
            seasonId: seasonalPartOfUrl,
            schoolYearId,
        };
    }

    // OPAZKA PAZI!: predavanja in vaje izgleda da imajo vedno? isto ime npr. APS2(63280)_(P|LV) -> nisem se videl primera ko bi npr. en imel stevilke za imenom drugi pa ne
    const getLectureBaseName = (lectureName: string) => lectureName.replace(/_(P|AV|LV)$/, "");

    const $ = cheerio.load(htmlAsString, { baseURI: urnikURL });
    const lecturesP: IndividualLectureAuditoryOrLaboratoryExcerise[] = [];
    const lecturesAV: IndividualLectureAuditoryOrLaboratoryExcerise[] = [];
    const lecturesLV: IndividualLectureAuditoryOrLaboratoryExcerise[] = [];
    // en navaden seznam, da je kasneje lazje matchat vaje s predavanji
    const parsedLectures: IndividualLectureAuditoryOrLaboratoryExcerise[] = [];

    $("div.tt-grid-col div.tt-entry").each((_, element) => {
        // nov format: pozicija in barva sta v CSS spremenljivkah, npr.
        // style="--row: 1; --rows: 3; --h: 6; --s: 130.48%; --l: 71.29%;"
        // --row je 0-based od 07:00, nas grid pa je 1-based (07:00 = vrstica 1)
        const cssVars: Record<string, string> = {};
        ($(element).attr("style") || "").split(";").forEach((declaration) => {
            const [name, ...value] = declaration.split(":");
            if (name?.trim().startsWith("--")) cssVars[name.trim()] = value.join(":").trim();
        });

        const row = parseInt(cssVars["--row"], 10);
        const rows = parseInt(cssVars["--rows"], 10);
        const day = $(element).closest("div.tt-grid-col").attr("data-day") || "";
        if (Number.isNaN(row) || Number.isNaN(rows) || !day) return;

        const saturation = Math.min(parseFloat(cssVars["--s"]) || 0, 100);
        const gridEntryAttributes: [string, string] = [
            `${row + 1} / span ${rows}`,
            `hsl(${cssVars["--h"] || 0}, ${saturation}%, ${cssVars["--l"] || "50%"})`,
        ];

        const gridArea = `day${day}`; // MON -> dayMON

        // dobimo predmete
        const lectureName = $(element).find("a.tt-subject").text().trim();

        const lectureNameHref = $(element).find("a.tt-subject").attr("href")?.trim() || "";

        const typeCleaned = $(element).find(".tt-entry-head .tt-type").text().trim(); // P, AV, LV

        // dobimo predavalnico in profesorja
        const classroom = $(element).find("a.tt-room").text().trim();
        const professor = $(element)
            .find("a.tt-teacher")
            .map((_, teacherElem) => $(teacherElem).text().trim())
            .get()
            .join(", ");

        // seznam skupin ki obiskujejo neko predavanje
        const groups: string[] = [];
        $(element)
            .find(".tt-entry-groups a")
            .each((_, groupElem) => {
                groups.push($(groupElem).text().trim());
            });

        // naredimo objekt za seznam
        const lecture = {
            gridPosition: gridEntryAttributes[0],
            lectureBackgroundColor: gridEntryAttributes[1],
            gridArea,
            lectureName,
            lectureNameHref,
            editModeFetchHref: lectureNameHref, // defaultamo na lectureNameHref
            classType: typeCleaned, // P, AV, LV (brez |)
            classroom,
            professor,
            groups,
            // flag pomemben za renderanje v LectureDescription.tsx
            isTemporaryAndShouldBeTreatedAsSuch: extractOnlyAuditoryAndLaboratoryExcerises ? true : false,
        };

        parsedLectures.push(lecture);

        // damo stvari v pravi list
        //
        // dodaten pogoj za ziher, čeprav uporabnik itak ne more premikat predavanj
        if (typeCleaned === "P" && extractOnlyAuditoryAndLaboratoryExcerises == false) {
            lecturesP.push(lecture);
        } else if (typeCleaned === "AV") {
            lecturesAV.push(lecture);
        } else if (typeCleaned === "LV") {
            lecturesLV.push(lecture);
        }
    });

    // vaje imajo itak pravilen href fetch target zato se indeksirajo pac bo subject base name
    const editableHrefByBaseName = new Map<string, string>();
    parsedLectures.forEach((lecture) => {
        if (lecture.classType === "LV" || lecture.classType === "AV") {
            editableHrefByBaseName.set(getLectureBaseName(lecture.lectureName), lecture.lectureNameHref);
        }
    });

    // predavanja si sposodijo href target od vaj(ce le te so na urniku - glej `getActivityPlusOneHref` za OS scenarij)
    lecturesP.forEach((lecture) => {
        lecture.editModeFetchHref =
            editableHrefByBaseName.get(getLectureBaseName(lecture.lectureName)) ?? lecture.lectureNameHref;
    });

    return {
        seasonId: seasonalPartOfUrl,
        schoolYearId,
        dateOfRequest: getNewDate(),
        lecturesP,
        lecturesAV,
        lecturesLV,
    };
}
